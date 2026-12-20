import systemParams from "../config/systemParams.js";
import { hostFits, leftoverScore } from "./placement.js";

/**
 * Best-Fit Decreasing consolidation.
 *
 * Running VMs are sorted by combined CPU+RAM demand, largest first.
 * Each VM is placed into the already-opened host with the smallest
 * leftover score. A new host is opened (Host-1, then Host-2, ...) only
 * when none of the opened hosts fit. Unopened hosts end empty and can
 * be powered off.
 *
 * Returns null when the fleet cannot be packed into the pool. The caller
 * must leave the database unchanged in that case.
 */
export function planBestFitDecreasing(hosts, runningVms) {
  const bins = [...hosts]
    .sort((a, b) => a.order - b.order)
    .map((host) => ({
      host,
      usedVcpu: 0,
      usedRamGb: 0,
      opened: false,
      vms: [],
    }));

  const demand = (vm) =>
    vm.vcpu / systemParams.VCPU_PER_HOST + vm.ramGb / systemParams.RAM_GB_PER_HOST;

  const sorted = [...runningVms].sort((a, b) => {
    const delta = demand(b) - demand(a);
    if (delta !== 0) return delta;
    return b.vcpu - a.vcpu || b.ramGb - a.ramGb || String(a.name).localeCompare(String(b.name));
  });

  const opened = [];

  for (const vm of sorted) {
    let best = null;
    let bestScore = Infinity;

    for (const bin of opened) {
      const view = {
        totalVcpu: bin.host.totalVcpu,
        usedVcpu: bin.usedVcpu,
        totalRamGb: bin.host.totalRamGb,
        usedRamGb: bin.usedRamGb,
      };
      if (!hostFits(view, vm.vcpu, vm.ramGb)) continue;
      const score = leftoverScore(view, vm.vcpu, vm.ramGb);
      if (score < bestScore) {
        best = bin;
        bestScore = score;
      }
    }

    if (!best) {
      const next = bins.find((bin) => !bin.opened);
      if (!next) return null;
      const empty = {
        totalVcpu: next.host.totalVcpu,
        usedVcpu: 0,
        totalRamGb: next.host.totalRamGb,
        usedRamGb: 0,
      };
      if (!hostFits(empty, vm.vcpu, vm.ramGb)) return null;
      next.opened = true;
      opened.push(next);
      best = next;
    }

    best.usedVcpu += vm.vcpu;
    best.usedRamGb += vm.ramGb;
    best.vms.push(vm);
  }

  return bins;
}
