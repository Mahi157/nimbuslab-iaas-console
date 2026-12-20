import { OS_IMAGES, RAM_GB_PER_HOST, VCPU_PER_HOST } from "../config/systemParams.js";
import { Host } from "../models/Host.js";
import { User } from "../models/User.js";
import { VirtualMachine } from "../models/VirtualMachine.js";
import { allocateCapacity, releaseCapacity } from "./capacity.js";
import { logEvent } from "./events.js";
import { fail } from "./http.js";
import { selectHost } from "./placement.js";
import { getPlacementPolicy } from "./settings.js";
import { presentVm, recordTelemetry } from "./telemetry.js";

function assertOwner(vm, user) {
  if (user.role === "admin") return;
  if (String(vm.tenant) !== String(user.id)) {
    throw fail(403, "Tenants can only manage their own VMs");
  }
}

function assertSize(vcpu, ramGb) {
  if (!Number.isInteger(vcpu) || vcpu < 1 || vcpu > VCPU_PER_HOST) {
    throw fail(400, `vCPU must be an integer between 1 and ${VCPU_PER_HOST}`);
  }
  if (!Number.isInteger(ramGb) || ramGb < 1 || ramGb > RAM_GB_PER_HOST) {
    throw fail(400, `RAM must be an integer between 1 and ${RAM_GB_PER_HOST} GB`);
  }
}

async function loadHosts() {
  return Host.find().sort({ order: 1 });
}

/**
 * Place a new Running VM.
 * Retries a few times if another request takes the chosen host's last slice
 * between the in-memory choice and the conditional update.
 */
export async function createAndStartVm(user, input) {
  const name = String(input.name || "").trim();
  const vcpu = Number(input.vcpu);
  const ramGb = Number(input.ramGb);
  const osImage = input.osImage;

  if (name.length < 2 || name.length > 40) {
    throw fail(400, "VM name must be between 2 and 40 characters");
  }
  assertSize(vcpu, ramGb);
  if (!OS_IMAGES.includes(osImage)) {
    throw fail(400, `OS image must be one of: ${OS_IMAGES.join(", ")}`);
  }

  let tenant = user;
  if (user.role === "admin" && input.tenantId) {
    const chosen = await User.findById(input.tenantId);
    if (!chosen) throw fail(400, "Tenant not found");
    tenant = { id: String(chosen._id), tenantName: chosen.tenantName, role: chosen.role };
  } else if (user.role !== "admin" && input.tenantId && String(input.tenantId) !== String(user.id)) {
    throw fail(403, "Tenants can only launch VMs for themselves");
  }

  const duplicate = await VirtualMachine.findOne({
    tenant: tenant.id,
    name,
    state: { $in: ["Running", "Stopped"] },
  });
  if (duplicate) throw fail(400, `A VM named ${name} already exists for this tenant`);

  const policy = await getPlacementPolicy();
  let placed = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const hosts = await loadHosts();
    const decision = selectHost(hosts, vcpu, ramGb, policy);
    if (!decision.host) throw fail(400, decision.reason);

    const reserved = await allocateCapacity(decision.host._id, vcpu, ramGb);
    if (reserved) {
      placed = { host: reserved, wokeHost: decision.wokeHost, policy };
      break;
    }
  }

  if (!placed) {
    const hosts = await loadHosts();
    const decision = selectHost(hosts, vcpu, ramGb, policy);
    throw fail(400, decision.reason || "Placement Rejected: No host has capacity for this VM");
  }

  let vm;
  try {
    vm = await VirtualMachine.create({
      name,
      vcpu,
      ramGb,
      osImage,
      tenant: tenant.id,
      tenantName: tenant.tenantName,
      host: placed.host._id,
      hostName: placed.host.name,
      state: "Running",
      transitioning: false,
    });
  } catch (error) {
    await releaseCapacity(placed.host._id, vcpu, ramGb);
    if (error?.code === 11000) throw fail(400, `A VM named ${name} already exists for this tenant`);
    throw error;
  }

  const wokeNote = placed.wokeHost ? ` Woke ${placed.host.name} from Powered Off.` : "";
  await logEvent({
    vm,
    type: "CREATE",
    host: placed.host,
    message: `Created ${vm.name} (${vm.vcpu} vCPU, ${vm.ramGb} GB, ${vm.osImage}).`,
  });
  await logEvent({
    vm,
    type: "START",
    host: placed.host,
    message: `Started ${vm.name} on ${placed.host.name} using ${policy}.${wokeNote}`,
  });
  await recordTelemetry();

  return {
    vm: presentVm(vm),
    policy,
    wokeHost: placed.wokeHost,
    migrated: false,
    message: `Placed ${vm.name} on ${placed.host.name} using ${policy}.${wokeNote}`,
  };
}

async function claim(id, fromState) {
  return VirtualMachine.findOneAndUpdate(
    { _id: id, state: fromState, transitioning: { $ne: true } },
    { $set: { transitioning: true } },
    { new: true }
  );
}

async function releaseClaim(id, fields) {
  await VirtualMachine.updateOne({ _id: id }, { $set: { transitioning: false, ...fields } });
}

export async function changeVmState(user, vmId, requested) {
  const vm = await VirtualMachine.findById(vmId);
  if (!vm) throw fail(404, "VM not found");
  assertOwner(vm, user);

  const action = String(requested || "").toLowerCase();
  if (["stop", "stopped"].includes(action)) return stopVm(vm);
  if (["start", "restart", "running"].includes(action)) return startVm(vm);
  if (["terminate", "terminated"].includes(action)) return terminateVm(vm);
  throw fail(400, "State must be stop, start, or terminate");
}

async function stopVm(vm) {
  if (vm.state !== "Running") throw fail(400, `Cannot stop a VM that is ${vm.state}`);
  const claimed = await claim(vm._id, "Running");
  if (!claimed) throw fail(409, "VM state changed. Refresh and try again.");

  try {
    await releaseCapacity(claimed.host, claimed.vcpu, claimed.ramGb);
    claimed.state = "Stopped";
    claimed.transitioning = false;
    await claimed.save();
    await logEvent({
      vm: claimed,
      type: "STOP",
      message: `Stopped ${claimed.name}. Freed ${claimed.vcpu} vCPU and ${claimed.ramGb} GB on ${claimed.hostName}.`,
    });
    await recordTelemetry();
    return {
      vm: presentVm(claimed),
      migrated: false,
      message: `${claimed.name} is Stopped. Capacity on ${claimed.hostName} was released.`,
    };
  } catch (error) {
    await releaseClaim(claimed._id, { state: "Running" });
    throw error;
  }
}

async function startVm(vm) {
  if (vm.state === "Terminated") throw fail(400, "Cannot start a Terminated VM");
  if (vm.state !== "Stopped") throw fail(400, `Cannot start a VM that is ${vm.state}`);

  const claimed = await claim(vm._id, "Stopped");
  if (!claimed) throw fail(409, "VM state changed. Refresh and try again.");

  try {
    const hosts = await loadHosts();
    const current = hosts.find((host) => String(host._id) === String(claimed.host));
    const policy = await getPlacementPolicy();

    if (current && current.totalVcpu - current.usedVcpu >= claimed.vcpu && current.totalRamGb - current.usedRamGb >= claimed.ramGb) {
      const reserved = await allocateCapacity(current._id, claimed.vcpu, claimed.ramGb);
      if (reserved) {
        claimed.state = "Running";
        claimed.hostName = reserved.name;
        claimed.transitioning = false;
        await claimed.save();
        const woke = current.status === "Powered Off" ? ` Woke ${reserved.name}.` : "";
        await logEvent({
          vm: claimed,
          type: "START",
          host: reserved,
          message: `Started ${claimed.name} on ${reserved.name}.${woke}`,
        });
        await recordTelemetry();
        return {
          vm: presentVm(claimed),
          migrated: false,
          message: `${claimed.name} is Running on ${reserved.name}.${woke}`,
        };
      }
    }

    const freshHosts = await loadHosts();
    const decision = selectHost(freshHosts, claimed.vcpu, claimed.ramGb, policy);
    if (!decision.host) throw fail(400, decision.reason);

    const reserved = await allocateCapacity(decision.host._id, claimed.vcpu, claimed.ramGb);
    if (!reserved) {
      const latest = selectHost(await loadHosts(), claimed.vcpu, claimed.ramGb, policy);
      throw fail(400, latest.reason || "Placement Rejected: No host has capacity for this VM");
    }

    const fromHost = current || { _id: claimed.host, name: claimed.hostName };
    claimed.state = "Running";
    claimed.host = reserved._id;
    claimed.hostName = reserved.name;
    claimed.transitioning = false;
    await claimed.save();

    await logEvent({
      vm: claimed,
      type: "MIGRATE",
      fromHost,
      toHost: reserved,
      host: reserved,
      message: `${claimed.name} auto-migrated from ${fromHost.name} to ${reserved.name} because ${fromHost.name} did not have enough free capacity.`,
    });
    await logEvent({
      vm: claimed,
      type: "START",
      host: reserved,
      message: `Started ${claimed.name} on ${reserved.name} after automatic migration.`,
    });
    await recordTelemetry();

    return {
      vm: presentVm(claimed),
      migrated: true,
      message: `${claimed.name} auto-migrated from ${fromHost.name} to ${reserved.name} because the original host lacked free capacity, then started.`,
    };
  } catch (error) {
    const latest = await VirtualMachine.findById(claimed._id);
    if (latest?.state === "Running") {
      await releaseClaim(claimed._id, {});
    } else {
      await releaseClaim(claimed._id, { state: "Stopped" });
    }
    throw error;
  }
}

async function terminateVm(vm) {
  if (vm.state === "Terminated") throw fail(400, "VM is already Terminated");
  const claimed = await claim(vm._id, vm.state);
  if (!claimed) throw fail(409, "VM state changed. Refresh and try again.");

  try {
    if (claimed.state === "Running") {
      await releaseCapacity(claimed.host, claimed.vcpu, claimed.ramGb);
    }
    const previous = claimed.state;
    claimed.state = "Terminated";
    claimed.transitioning = false;
    await claimed.save();
    await logEvent({
      vm: claimed,
      type: "TERMINATE",
      message: `Terminated ${claimed.name} from ${previous}.`,
    });
    await recordTelemetry();
    return {
      vm: presentVm(claimed),
      migrated: false,
      message: `${claimed.name} is Terminated.`,
    };
  } catch (error) {
    await releaseClaim(claimed._id, {});
    throw error;
  }
}

/**
 * Admin live migration. The VM must already be Running.
 * Capacity is reserved on the target before it is released on the source.
 */
export async function migrateVm(user, vmId, targetHostId, options = {}) {
  if (user.role !== "admin") throw fail(403, "Admin access required");
  if (!targetHostId) throw fail(400, "targetHostId is required");

  const vm = await VirtualMachine.findById(vmId);
  if (!vm) throw fail(404, "VM not found");
  if (vm.state !== "Running") throw fail(400, "Migration Rejected: VM is not Running");
  if (String(vm.host) === String(targetHostId)) {
    throw fail(400, "Migration Rejected: target host is the current host");
  }

  const target = await Host.findById(targetHostId);
  if (!target) throw fail(400, "Migration Rejected: target host does not exist");

  const freeV = target.totalVcpu - target.usedVcpu;
  const freeR = target.totalRamGb - target.usedRamGb;
  if (freeV < vm.vcpu) {
    throw fail(400, `Migration Rejected: ${target.name} does not have ${vm.vcpu} free vCPUs available (free: ${freeV})`);
  }
  if (freeR < vm.ramGb) {
    throw fail(400, `Migration Rejected: ${target.name} does not have ${vm.ramGb} GB free RAM available (free: ${freeR} GB)`);
  }

  const claimed = await claim(vm._id, "Running");
  if (!claimed) throw fail(409, "VM state changed. Refresh and try again.");

  const source = { _id: claimed.host, name: claimed.hostName };
  let reserved = null;
  try {
    reserved = await allocateCapacity(target._id, claimed.vcpu, claimed.ramGb);
    if (!reserved) {
      const fresh = await Host.findById(target._id);
      const latestV = fresh ? fresh.totalVcpu - fresh.usedVcpu : 0;
      const latestR = fresh ? fresh.totalRamGb - fresh.usedRamGb : 0;
      if (latestV < claimed.vcpu) {
        throw fail(400, `Migration Rejected: ${target.name} does not have ${claimed.vcpu} free vCPUs available (free: ${latestV})`);
      }
      throw fail(400, `Migration Rejected: ${target.name} does not have ${claimed.ramGb} GB free RAM available (free: ${latestR} GB)`);
    }

    await releaseCapacity(source._id, claimed.vcpu, claimed.ramGb);
    try {
      claimed.host = reserved._id;
      claimed.hostName = reserved.name;
      claimed.transitioning = false;
      await claimed.save();
    } catch (saveError) {
      await releaseCapacity(reserved._id, claimed.vcpu, claimed.ramGb);
      await allocateCapacity(source._id, claimed.vcpu, claimed.ramGb);
      reserved = null;
      throw saveError;
    }
    const destination = reserved;
    reserved = null;

    const message = options.message || `Migrated ${claimed.name} from ${source.name} to ${destination.name}.`;
    await logEvent({
      vm: claimed,
      type: "MIGRATE",
      fromHost: source,
      toHost: destination,
      host: destination,
      message,
    });
    await recordTelemetry();
    return { vm: presentVm(claimed), migrated: true, message, fromHost: source.name, toHost: destination.name };
  } catch (error) {
    if (reserved) await releaseCapacity(reserved._id, claimed.vcpu, claimed.ramGb);
    await releaseClaim(claimed._id, { state: "Running" });
    throw error;
  }
}
