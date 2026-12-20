/**
 * Strict event-log billing.
 *
 * A billable stretch starts at a START event and ends at the next STOP or
 * TERMINATE. If START is still unmatched, the VM is running and the stretch
 * ends at `now`. MIGRATE and CONSOLIDATE_MIGRATE do not affect the clock.
 * VM.createdAt is intentionally not an input.
 */

import { RAM_RATE_PER_GB_HOUR, VCPU_RATE_PER_HOUR } from "../config/systemParams.js";

export function roundTo(value, places) {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function intervalsForEvents(events, nowMs) {
  const sorted = [...events].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
  const intervals = [];
  let openStart = null;

  for (const event of sorted) {
    const at = new Date(event.timestamp).getTime();
    if (Number.isNaN(at)) continue;

    if (event.type === "START") {
      // A second START while the clock is already running would drop time, so ignore it.
      if (openStart == null) openStart = at;
    } else if (event.type === "STOP" || event.type === "TERMINATE") {
      if (openStart != null && at > openStart) {
        intervals.push({ start: openStart, end: at });
      }
      openStart = null;
    }
  }

  if (openStart != null && nowMs > openStart) {
    intervals.push({ start: openStart, end: nowMs });
  }

  return intervals;
}

export function billOneVm(vm, events, nowMs = Date.now()) {
  const intervals = intervalsForEvents(events, nowMs);
  const runningMs = intervals.reduce((sum, interval) => sum + (interval.end - interval.start), 0);
  const runningSeconds = runningMs / 1000;
  const hours = runningSeconds / 3600;
  const vcpuHours = hours * vm.vcpu;
  const ramGbHours = hours * vm.ramGb;
  const vcpuCost = vcpuHours * VCPU_RATE_PER_HOUR;
  const ramCost = ramGbHours * RAM_RATE_PER_GB_HOUR;
  const totalCost = vcpuCost + ramCost;

  return {
    vmId: String(vm._id || vm.id),
    name: vm.name,
    tenantId: String(vm.tenant),
    tenantName: vm.tenantName,
    state: vm.state,
    vcpu: vm.vcpu,
    ramGb: vm.ramGb,
    osImage: vm.osImage,
    hostName: vm.hostName || "",
    runningSeconds: roundTo(runningSeconds, 4),
    vcpuHours: roundTo(vcpuHours, 4),
    ramGbHours: roundTo(ramGbHours, 4),
    vcpuCost: roundTo(vcpuCost, 4),
    ramCost: roundTo(ramCost, 4),
    totalCost: roundTo(totalCost, 4),
    totalCostPrecise: totalCost.toFixed(4),
    totalCostSummary: totalCost.toFixed(2),
  };
}

function addBills(target, bill) {
  target.runningSeconds += bill.runningSeconds;
  target.vcpuHours += bill.vcpuHours;
  target.ramGbHours += bill.ramGbHours;
  target.vcpuCost += bill.vcpuCost;
  target.ramCost += bill.ramCost;
  target.totalCost += bill.totalCost;
}

function finishRollup(row) {
  row.runningSeconds = roundTo(row.runningSeconds, 4);
  row.vcpuHours = roundTo(row.vcpuHours, 4);
  row.ramGbHours = roundTo(row.ramGbHours, 4);
  row.vcpuCost = roundTo(row.vcpuCost, 4);
  row.ramCost = roundTo(row.ramCost, 4);
  row.totalCost = roundTo(row.totalCost, 4);
  row.totalCostPrecise = row.totalCost.toFixed(4);
  row.totalCostSummary = row.totalCost.toFixed(2);
  return row;
}

export function buildBill(vms, eventsByVmId, nowMs = Date.now()) {
  const vmBills = vms.map((vm) => billOneVm(vm, eventsByVmId.get(String(vm._id)) || [], nowMs));
  const tenantMap = new Map();

  for (const bill of vmBills) {
    if (!tenantMap.has(bill.tenantId)) {
      tenantMap.set(bill.tenantId, {
        tenantId: bill.tenantId,
        tenantName: bill.tenantName,
        vmCount: 0,
        runningSeconds: 0,
        vcpuHours: 0,
        ramGbHours: 0,
        vcpuCost: 0,
        ramCost: 0,
        totalCost: 0,
      });
    }
    const row = tenantMap.get(bill.tenantId);
    row.vmCount += 1;
    addBills(row, bill);
  }

  const tenants = [...tenantMap.values()]
    .map(finishRollup)
    .sort((a, b) => a.tenantName.localeCompare(b.tenantName));

  const summary = finishRollup({
    vmCount: vmBills.length,
    tenantCount: tenants.length,
    runningSeconds: 0,
    vcpuHours: 0,
    ramGbHours: 0,
    vcpuCost: 0,
    ramCost: 0,
    totalCost: 0,
  });
  for (const bill of vmBills) addBills(summary, bill);
  finishRollup(summary);

  return {
    currency: "INR",
    rates: {
      vcpuPerHour: VCPU_RATE_PER_HOUR,
      ramPerGbHour: RAM_RATE_PER_GB_HOUR,
    },
    generatedAt: new Date(nowMs).toISOString(),
    vms: vmBills,
    tenants,
    summary,
  };
}
