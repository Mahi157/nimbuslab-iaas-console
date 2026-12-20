import systemParams from "../config/systemParams.js";
import Host from "../models/Host.js";
import User from "../models/User.js";
import VirtualMachine from "../models/VirtualMachine.js";
import { HttpError } from "../utils/httpError.js";
import { chooseHost, freeRamGb, freeVcpu, hostFits, slaRatios } from "./placement.js";
import { getPlacementPolicy } from "./settings.js";
import { logEvent } from "./events.js";
import { recordTelemetry } from "./telemetry.js";
import { planBestFitDecreasing } from "./consolidation.js";
import { presentVm } from "./present.js";
import { parseVmRequest, normalizeStateAction } from "./validate.js";

/**
 * VM lifecycle, live migration, consolidation, and the noisy-neighbor
 * rebalancer. Host usage is reserved with a conditional update so two
 * concurrent launches cannot both pass a stale capacity check.
 */

function actorOwns(actor, vm) {
  return actor.role === "admin" || String(vm.tenant) === String(actor.id);
}

async function requireVm(vmId) {
  const vm = await VirtualMachine.findById(vmId);
  if (!vm) throw new HttpError(404, "VM not found");
  return vm;
}

async function resolveTenant(actor, tenantId) {
  if (actor.role !== "admin" || !tenantId) {
    const self = await User.findById(actor.id);
    if (!self) throw new HttpError(401, "Account no longer exists");
    return self;
  }
  const chosen = await User.findById(tenantId);
  if (!chosen) throw new HttpError(400, "Unknown tenant");
  return chosen;
}

/** Claim capacity and wake the host when it was Powered Off. */
async function reserveCapacity(hostId, vcpu, ramGb) {
  return Host.findOneAndUpdate(
    {
      _id: hostId,
      $expr: {
        $and: [
          { $gte: [{ $subtract: ["$totalVcpu", "$usedVcpu"] }, vcpu] },
          { $gte: [{ $subtract: ["$totalRamGb", "$usedRamGb"] }, ramGb] },
        ],
      },
    },
    {
      $inc: { usedVcpu: vcpu, usedRamGb: ramGb },
      $set: { status: "Active" },
    },
    { new: true }
  );
}

/** Return capacity. Usage is clamped at zero so a double-release cannot go negative. */
async function releaseCapacity(hostId, vcpu, ramGb) {
  if (!hostId) return;
  await Host.updateOne({ _id: hostId }, [
    {
      $set: {
        usedVcpu: { $max: [0, { $subtract: ["$usedVcpu", vcpu] }] },
        usedRamGb: { $max: [0, { $subtract: ["$usedRamGb", ramGb] }] },
      },
    },
  ]);
}

function migrationRejection(host, vcpu, ramGb) {
  const vFree = freeVcpu(host);
  const rFree = freeRamGb(host);
  if (vFree < vcpu) {
    return `Migration Rejected: ${host.name} has ${vFree} free vCPUs, but this VM needs ${vcpu}`;
  }
  if (rFree < ramGb) {
    return `Migration Rejected: ${host.name} has ${rFree} GB free RAM, but this VM needs ${ramGb} GB`;
  }
  return `Migration Rejected: ${host.name} cannot fit this VM`;
}

async function loadHosts() {
  return Host.find().sort({ order: 1 });
}

export async function createAndStartVm(actor, body) {
  const spec = parseVmRequest(body);
  const tenant = await resolveTenant(actor, body?.tenantId);

  const duplicate = await VirtualMachine.findOne({
    tenant: tenant._id,
    name: spec.name,
    state: { $ne: "Terminated" },
  });
  if (duplicate) {
    throw new HttpError(400, `A VM named "${spec.name}" already exists for ${tenant.tenantName}`);
  }

  const policy = await getPlacementPolicy();
  const hosts = await loadHosts();
  const decision = chooseHost(hosts, { vcpu: spec.vcpu, ramGb: spec.ramGb, policy });
  if (!decision.host) throw new HttpError(400, decision.reason);

  const reserved = await reserveCapacity(decision.host._id, spec.vcpu, spec.ramGb);
  if (!reserved) {
    const fresh = await loadHosts();
    throw new HttpError(400, chooseHost(fresh, { vcpu: spec.vcpu, ramGb: spec.ramGb, policy }).reason
      || "Placement Rejected: No host has capacity for this VM");
  }

  const vm = await VirtualMachine.create({
    name: spec.name,
    vcpu: spec.vcpu,
    ramGb: spec.ramGb,
    osImage: spec.osImage,
    tenant: tenant._id,
    tenantName: tenant.tenantName,
    host: reserved._id,
    hostName: reserved.name,
    state: "Running",
  });

  const createdAt = new Date();
  await logEvent({
    vm,
    type: "CREATE",
    host: reserved,
    timestamp: createdAt,
    message: `Requested ${spec.vcpu} vCPU and ${spec.ramGb} GB (${spec.osImage})`,
  });
  await logEvent({
    vm,
    type: "START",
    host: reserved,
    timestamp: new Date(createdAt.getTime() + 1),
    message: `Placed on ${reserved.name} using ${policy}`,
  });
  await recordTelemetry("create");

  const woke = decision.waking
    ? ` Woke ${reserved.name} from Powered Off.`
    : "";

  return {
    message: `${vm.name} is Running on ${reserved.name} (${policy}).${woke}`,
    placementPolicy: policy,
    vm: presentVm(vm),
  };
}

async function startInPlace(vm, host, policyNote) {
  vm.state = "Running";
  vm.host = host._id;
  vm.hostName = host.name;
  await vm.save();
  await logEvent({
    vm,
    type: "START",
    host,
    message: policyNote,
  });
  await recordTelemetry("start");
  return {
    migrated: false,
    message: `${vm.name} started on ${host.name}.`,
    vm: presentVm(vm),
  };
}

export async function changeVmState(actor, vmId, requestedState) {
  const action = normalizeStateAction(requestedState);
  const vm = await requireVm(vmId);
  if (!actorOwns(actor, vm)) throw new HttpError(403, "You can only modify VMs for your own tenant");

  if (action === "stop") {
    if (vm.state !== "Running") throw new HttpError(400, "Only a Running VM can be stopped");
    await releaseCapacity(vm.host, vm.vcpu, vm.ramGb);
    vm.state = "Stopped";
    await vm.save();
    await logEvent({
      vm,
      type: "STOP",
      host: { _id: vm.host, name: vm.hostName },
      message: `Released ${vm.vcpu} vCPU and ${vm.ramGb} GB on ${vm.hostName}`,
    });
    await recordTelemetry("stop");
    return {
      message: `${vm.name} stopped. ${vm.vcpu} vCPU and ${vm.ramGb} GB RAM released on ${vm.hostName}.`,
      vm: presentVm(vm),
    };
  }

  if (action === "terminate") {
    if (vm.state === "Terminated") throw new HttpError(400, "VM is already Terminated");
    if (vm.state === "Running") {
      await releaseCapacity(vm.host, vm.vcpu, vm.ramGb);
    }
    const previous = vm.state;
    vm.state = "Terminated";
    await vm.save();
    await logEvent({
      vm,
      type: "TERMINATE",
      host: { _id: vm.host, name: vm.hostName },
      message: previous === "Running"
        ? `Terminated while Running and released resources on ${vm.hostName}`
        : "Terminated while Stopped. Resources were already free.",
    });
    await recordTelemetry("terminate");
    return { message: `${vm.name} terminated.`, vm: presentVm(vm) };
  }

  if (vm.state !== "Stopped") {
    throw new HttpError(400, "Only a Stopped VM can be started");
  }

  const original = await Host.findById(vm.host);
  if (original) {
    const wasOff = original.status === "Powered Off";
    const reserved = await reserveCapacity(original._id, vm.vcpu, vm.ramGb);
    if (reserved) {
      const result = await startInPlace(
        vm,
        reserved,
        wasOff
          ? `Woke ${reserved.name} from Powered Off and started the VM`
          : `Started on original host ${reserved.name}`
      );
      if (wasOff) {
        result.message = `${vm.name} started on ${reserved.name}. The host was powered back on.`;
      }
      return result;
    }
  }

  // Original host is gone or full — place again with the live policy.
  const policy = await getPlacementPolicy();
  const hosts = await loadHosts();
  const decision = chooseHost(hosts, { vcpu: vm.vcpu, ramGb: vm.ramGb, policy });
  if (!decision.host) throw new HttpError(400, decision.reason);

  if (original && String(decision.host._id) === String(original._id)) {
    const retry = await reserveCapacity(original._id, vm.vcpu, vm.ramGb);
    if (!retry) throw new HttpError(400, decision.reason);
    return startInPlace(vm, retry, `Started on original host ${retry.name}`);
  }

  const target = await reserveCapacity(decision.host._id, vm.vcpu, vm.ramGb);
  if (!target) {
    const fresh = await loadHosts();
    const again = chooseHost(fresh, { vcpu: vm.vcpu, ramGb: vm.ramGb, policy });
    throw new HttpError(400, again.reason || decision.reason);
  }

  const fromName = vm.hostName || "unassigned";
  const fromRef = original ? { _id: original._id, name: original.name } : null;
  const stamp = new Date();

  vm.host = target._id;
  vm.hostName = target.name;
  vm.state = "Running";
  await vm.save();

  await logEvent({
    vm,
    type: "MIGRATE",
    fromHost: fromRef,
    toHost: target,
    host: target,
    timestamp: stamp,
    message: `Auto-migrated on start because ${fromName} lacked free capacity (${policy})`,
  });
  await logEvent({
    vm,
    type: "START",
    host: target,
    timestamp: new Date(stamp.getTime() + 1),
    message: `Started on ${target.name} after automatic migration`,
  });
  await recordTelemetry("auto-migrate-start");

  return {
    migrated: true,
    message: `${vm.name} auto-migrated from ${fromName} to ${target.name} because ${fromName} did not have enough free vCPU or RAM. Placement policy: ${policy}.`,
    vm: presentVm(vm),
  };
}

export async function migrateVm(vmId, targetHostId) {
  const vm = await requireVm(vmId);
  if (vm.state !== "Running") {
    throw new HttpError(400, "Migration Rejected: VM is not Running");
  }
  if (!targetHostId) throw new HttpError(400, "Migration Rejected: targetHostId is required");

  const target = await Host.findById(targetHostId);
  if (!target) throw new HttpError(400, "Migration Rejected: target host does not exist");
  if (String(target._id) === String(vm.host)) {
    throw new HttpError(400, "Migration Rejected: Target host is the VM's current host");
  }
  if (!hostFits(target, vm.vcpu, vm.ramGb)) {
    throw new HttpError(400, migrationRejection(target, vm.vcpu, vm.ramGb));
  }

  const reserved = await reserveCapacity(target._id, vm.vcpu, vm.ramGb);
  if (!reserved) {
    const fresh = await Host.findById(target._id);
    throw new HttpError(400, migrationRejection(fresh || target, vm.vcpu, vm.ramGb));
  }

  const source = await Host.findById(vm.host);
  await releaseCapacity(vm.host, vm.vcpu, vm.ramGb);

  const fromName = vm.hostName;
  vm.host = reserved._id;
  vm.hostName = reserved.name;
  await vm.save();

  await logEvent({
    vm,
    type: "MIGRATE",
    fromHost: source ? { _id: source._id, name: source.name } : { _id: null, name: fromName },
    toHost: reserved,
    host: reserved,
    message: `Live migration from ${fromName} to ${reserved.name}`,
  });
  await recordTelemetry("migrate");

  return {
    message: `${vm.name} migrated from ${fromName} to ${reserved.name}.`,
    vm: presentVm(vm),
  };
}

export async function consolidateFleet() {
  const hosts = await loadHosts();
  const running = await VirtualMachine.find({ state: "Running" });
  const bins = planBestFitDecreasing(hosts, running);

  if (!bins) {
    throw new HttpError(
      400,
      "Consolidation aborted: running VMs cannot be packed within host capacity. No changes were made."
    );
  }

  const hostById = new Map(hosts.map((host) => [String(host._id), host]));
  const moves = [];

  for (const bin of bins) {
    for (const vm of bin.vms) {
      if (String(vm.host) !== String(bin.host._id)) {
        moves.push({
          vm,
          from: hostById.get(String(vm.host)) || null,
          to: bin.host,
        });
      }
    }
  }

  // Absolute totals match the packing plan. Empty hosts drop to Powered Off.
  for (const bin of bins) {
    const occupied = bin.usedVcpu > 0 || bin.usedRamGb > 0;
    await Host.updateOne(
      { _id: bin.host._id },
      {
        $set: {
          usedVcpu: bin.usedVcpu,
          usedRamGb: bin.usedRamGb,
          status: occupied ? "Active" : "Powered Off",
        },
      }
    );
  }

  const stamp = Date.now();
  const migrations = [];
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index];
    await VirtualMachine.updateOne(
      { _id: move.vm._id },
      { $set: { host: move.to._id, hostName: move.to.name } }
    );
    const fromName = move.from?.name || move.vm.hostName;
    await logEvent({
      vm: move.vm,
      type: "CONSOLIDATE_MIGRATE",
      fromHost: move.from ? { _id: move.from._id, name: move.from.name } : null,
      toHost: { _id: move.to._id, name: move.to.name },
      host: { _id: move.to._id, name: move.to.name },
      timestamp: new Date(stamp + index),
      message: `Server consolidation moved VM from ${fromName} to ${move.to.name}`,
    });
    migrations.push({ vmId: String(move.vm._id), vmName: move.vm.name, fromHost: fromName, toHost: move.to.name });
  }

  let hostsPoweredOff = 0;
  for (const host of hosts) {
    const bin = bins.find((item) => String(item.host._id) === String(host._id));
    const nowEmpty = bin && bin.usedVcpu === 0 && bin.usedRamGb === 0;
    if (host.status === "Active" && nowEmpty) hostsPoweredOff += 1;
  }

  const wattsSaved = hostsPoweredOff * systemParams.HOST_POWER_IDLE_WATTS;
  await recordTelemetry("consolidate");

  const message = hostsPoweredOff === 0
    ? `Consolidation complete. VMs were packed with Best-Fit Decreasing. ${migrations.length} migration(s). No additional host could be powered off (${wattsSaved} W saved).`
    : `Consolidation complete. Powered off ${hostsPoweredOff} host(s) and saved ${wattsSaved} W (${systemParams.HOST_POWER_IDLE_WATTS} W idle each). ${migrations.length} live migration(s).`;

  return { message, hostsPoweredOff, wattsSaved, migrations };
}

export async function rebalanceFleet() {
  const hosts = await loadHosts();
  const hot = hosts
    .map((host) => ({ host, ...slaRatios(host) }))
    .filter((row) => row.host.status === "Active" && row.hot)
    .sort((a, b) => Math.max(b.cpu, b.ram) - Math.max(a.cpu, a.ram));

  if (hot.length === 0) {
    return {
      rebalanced: false,
      message: "No SLA contention risk. Every Active host is under 85% vCPU and 85% RAM.",
    };
  }

  const source = hot[0].host;
  const running = await VirtualMachine.find({ host: source._id, state: "Running" });
  if (running.length === 0) {
    throw new HttpError(400, `Rebalance Rejected: ${source.name} is over the SLA line but has no Running VM to move`);
  }

  // Highest-load guest on the hottest host leaves first.
  const victim = [...running].sort((a, b) => {
    const load = (vm) => vm.vcpu / source.totalVcpu + vm.ramGb / source.totalRamGb;
    return load(b) - load(a) || b.vcpu - a.vcpu;
  })[0];

  const aloneTooBig =
    victim.vcpu / source.totalVcpu >= systemParams.SLA_RISK_RATIO
    || victim.ramGb / source.totalRamGb >= systemParams.SLA_RISK_RATIO;
  if (aloneTooBig) {
    throw new HttpError(
      400,
      `Rebalance Rejected: ${victim.name} alone exceeds the 85% SLA line of a host (${victim.vcpu} vCPU, ${victim.ramGb} GB RAM). Shrink or split this VM.`
    );
  }

  const others = hosts.filter((host) => String(host._id) !== String(source._id));
  const candidates = others.filter((host) => hostFits(host, victim.vcpu, victim.ramGb));

  if (candidates.length === 0) {
    throw new HttpError(
      400,
      `Rebalance Rejected: ${source.name} is an SLA contention risk, but no other host can fit ${victim.name} (${victim.vcpu} vCPU, ${victim.ramGb} GB RAM)`
    );
  }

  const loadOf = (host) => {
    const cpu = host.totalVcpu ? host.usedVcpu / host.totalVcpu : 0;
    const ram = host.totalRamGb ? host.usedRamGb / host.totalRamGb : 0;
    return cpu + ram;
  };
  const staysHealthy = (host) => {
    const cpu = (host.usedVcpu + victim.vcpu) / host.totalVcpu;
    const ram = (host.usedRamGb + victim.ramGb) / host.totalRamGb;
    return cpu < systemParams.SLA_RISK_RATIO && ram < systemParams.SLA_RISK_RATIO;
  };
  // Prefer a destination that remains under the SLA line; otherwise the least loaded host that fits.
  const healthy = candidates.filter(staysHealthy);
  const pool = healthy.length > 0 ? healthy : candidates;
  pool.sort((a, b) => loadOf(a) - loadOf(b) || a.order - b.order);
  const chosen = pool[0];

  const reserved = await reserveCapacity(chosen._id, victim.vcpu, victim.ramGb);
  if (!reserved) {
    throw new HttpError(
      400,
      `Rebalance Rejected: ${chosen.name} no longer has room for ${victim.name}`
    );
  }
  await releaseCapacity(source._id, victim.vcpu, victim.ramGb);

  victim.host = reserved._id;
  victim.hostName = reserved.name;
  await victim.save();

  await logEvent({
    vm: victim,
    type: "REBALANCE",
    fromHost: { _id: source._id, name: source.name },
    toHost: reserved,
    host: reserved,
    message: `Noisy-neighbor rebalance moved the highest-load VM off ${source.name} (SLA contention risk) onto ${reserved.name}`,
  });
  await recordTelemetry("rebalance");

  const riskHosts = hot.map((row) => row.host.name);
  return {
    rebalanced: true,
    message: `Rebalanced: moved ${victim.name} from ${source.name} to ${reserved.name} to relieve SLA contention.`,
    vmName: victim.name,
    fromHost: source.name,
    toHost: reserved.name,
    riskHosts,
    vm: presentVm(victim),
  };
}
