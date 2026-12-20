/**
 * Fleet-wide admin actions.
 * Consolidation repacks running VMs with Best-Fit Decreasing and powers off empty hosts.
 * Rebalance moves the hottest VM off the host that has crossed the 85% SLA line.
 */

import { HOST_POWER_IDLE_WATTS, SLA_RISK_THRESHOLD } from "../config/systemParams.js";
import { Host } from "../models/Host.js";
import { VirtualMachine } from "../models/VirtualMachine.js";
import { logEvent } from "./events.js";
import { fail } from "./http.js";
import { hostFits, packBestFitDecreasing } from "./placement.js";
import { migrateVm } from "./vmService.js";
import { recordTelemetry, utilization } from "./telemetry.js";

function pressure(host) {
  const stats = utilization(host);
  return Math.max(stats.cpuRatio, stats.ramRatio);
}

export async function consolidateFleet() {
  const hosts = await Host.find().sort({ order: 1 });
  const running = await VirtualMachine.find({ state: "Running" });
  const plan = packBestFitDecreasing(running, hosts);

  if (!plan) {
    throw fail(
      400,
      "Consolidation aborted: running VMs cannot be repacked inside host capacity. No hosts were changed."
    );
  }

  const assignment = new Map();
  for (const bin of plan) {
    for (const vmId of bin.vmIds) assignment.set(vmId, bin);
  }

  const migrations = [];
  for (const vm of running) {
    const bin = assignment.get(String(vm._id));
    if (!bin) {
      throw fail(400, "Consolidation aborted: a running VM was left unpacked. No hosts were changed.");
    }
    const nextHost = bin.host;
    if (String(vm.host) !== String(nextHost._id)) {
      const fromHost = { _id: vm.host, name: vm.hostName };
      vm.host = nextHost._id;
      vm.hostName = nextHost.name;
      await vm.save();
      await logEvent({
        vm,
        type: "CONSOLIDATE_MIGRATE",
        fromHost,
        toHost: nextHost,
        host: nextHost,
        message: `Consolidation moved ${vm.name} from ${fromHost.name} to ${nextHost.name}.`,
      });
      migrations.push({ vmId: String(vm._id), vmName: vm.name, fromHost: fromHost.name, toHost: nextHost.name });
    }
  }

  let hostsPoweredOff = 0;
  for (const bin of plan) {
    const host = bin.host;
    const previous = host.status;
    host.usedVcpu = bin.usedVcpu;
    host.usedRamGb = bin.usedRamGb;
    host.status = bin.usedVcpu > 0 || bin.usedRamGb > 0 ? "Active" : "Powered Off";
    if (previous === "Active" && host.status === "Powered Off") hostsPoweredOff += 1;
    await host.save();
  }

  await recordTelemetry();
  const wattsSaved = hostsPoweredOff * HOST_POWER_IDLE_WATTS;

  return {
    hostsPoweredOff,
    wattsSaved,
    idleWattsPerHost: HOST_POWER_IDLE_WATTS,
    migrations,
    message:
      hostsPoweredOff > 0
        ? `Consolidation complete. Powered off ${hostsPoweredOff} host${hostsPoweredOff === 1 ? "" : "s"} and saved ${wattsSaved} W.`
        : "Consolidation complete. VMs are already packed; no additional host was powered off.",
  };
}

export async function rebalanceFleet(adminUser) {
  const hosts = await Host.find().sort({ order: 1 });
  const risky = hosts
    .filter((host) => host.status === "Active" && pressure(host) >= SLA_RISK_THRESHOLD)
    .sort((a, b) => pressure(b) - pressure(a) || a.order - b.order);

  if (!risky.length) {
    return {
      rebalanced: false,
      message: "No SLA contention risk. Every host is under 85% vCPU and 85% RAM.",
    };
  }

  const source = risky[0];
  const vms = await VirtualMachine.find({ host: source._id, state: "Running" });
  if (!vms.length) {
    return {
      rebalanced: false,
      message: `${source.name} is above the SLA line but has no running VM to move.`,
    };
  }

  const hottest = [...vms].sort((a, b) => {
    const score = (vm) => vm.vcpu / source.totalVcpu + vm.ramGb / source.totalRamGb;
    return score(b) - score(a);
  })[0];

  const others = hosts.filter((host) => String(host._id) !== String(source._id));
  const activeFits = others.filter((host) => host.status === "Active" && hostFits(host, hottest.vcpu, hottest.ramGb));
  const pool = activeFits.length
    ? activeFits
    : others.filter((host) => hostFits(host, hottest.vcpu, hottest.ramGb));

  if (!pool.length) {
    throw fail(
      400,
      `Rebalance Rejected: ${source.name} exceeds 85% utilization but no other host can fit ${hottest.name} (${hottest.vcpu} vCPU, ${hottest.ramGb} GB RAM).`
    );
  }

  const target = pool.reduce((best, host) => {
    if (pressure(host) < pressure(best)) return host;
    if (pressure(host) === pressure(best) && host.order < best.order) return host;
    return best;
  });

  const peak = Math.round(pressure(source) * 1000) / 10;
  const message = `Noisy-neighbor rebalance moved ${hottest.name} from ${source.name} (${peak}% peak) to ${target.name} to clear SLA contention.`;
  const moved = await migrateVm(adminUser, hottest._id, target._id, { message });

  return {
    rebalanced: true,
    vmName: hottest.name,
    fromHost: source.name,
    toHost: target.name,
    peakPercent: peak,
    message,
    migration: moved,
  };
}
