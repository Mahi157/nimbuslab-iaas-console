import assert from "node:assert/strict";
import test from "node:test";
import { billOneVm, intervalsForEvents } from "../services/billing.js";
import { packBestFitDecreasing, selectHost } from "../services/placement.js";

function host(name, order, usedVcpu, usedRamGb, status = "Active") {
  return {
    name,
    order,
    status,
    totalVcpu: 24,
    totalRamGb: 32,
    usedVcpu,
    usedRamGb,
  };
}

test("Best-Fit chooses the smallest leftover that can hold both resources", () => {
  const hosts = [
    host("Host-1", 1, 14, 22),
    host("Host-2", 2, 16, 12),
    host("Host-3", 3, 4, 24),
  ];
  const decision = selectHost(hosts, 6, 6, "Best-Fit");
  assert.equal(decision.host.name, "Host-1");
  assert.equal(decision.wokeHost, false);
});

test("First-Fit walks Host-1 to Host-4 and skips a host that is short on RAM", () => {
  const hosts = [
    host("Host-1", 1, 14, 22),
    host("Host-2", 2, 16, 12),
    host("Host-3", 3, 4, 24),
  ];
  const decision = selectHost(hosts, 6, 12, "First-Fit");
  assert.equal(decision.host.name, "Host-2");
});

test("a Powered Off host is woken only when no Active host fits", () => {
  const hosts = [
    host("Host-1", 1, 23, 0, "Active"),
    host("Host-2", 2, 0, 0, "Powered Off"),
  ];
  const woken = selectHost(hosts, 4, 4, "Best-Fit");
  assert.equal(woken.host.name, "Host-2");
  assert.equal(woken.wokeHost, true);

  const stay = selectHost(
    [host("Host-1", 1, 0, 0, "Active"), host("Host-2", 2, 0, 0, "Powered Off")],
    2,
    2,
    "First-Fit"
  );
  assert.equal(stay.host.name, "Host-1");
  assert.equal(stay.wokeHost, false);
});

test("rejection text names the missing resource and the best remaining host", () => {
  const ramHosts = [host("Host-1", 1, 0, 22), host("Host-2", 2, 0, 20)];
  const ram = selectHost(ramHosts, 4, 16, "Best-Fit");
  assert.equal(
    ram.reason,
    "Placement Rejected: No single host has 16 GB free RAM available (max available: 12 GB on Host-2)"
  );

  const cpuHosts = [host("Host-1", 1, 20, 0), host("Host-2", 2, 16, 0)];
  const cpu = selectHost(cpuHosts, 12, 4, "First-Fit");
  assert.equal(cpu.reason, "Placement Rejected: No host has 12 free vCPUs available");
});

test("Best-Fit Decreasing packs large VMs onto the fewest leading hosts", () => {
  const hosts = [1, 2, 3, 4].map((order) => host(`Host-${order}`, order, 0, 0));
  const vms = [
    { _id: "a", vcpu: 20, ramGb: 20 },
    { _id: "b", vcpu: 20, ramGb: 20 },
    { _id: "c", vcpu: 4, ramGb: 4 },
  ];
  const bins = packBestFitDecreasing(vms, hosts);
  const opened = bins.filter((bin) => bin.opened);
  assert.equal(opened.length, 2);
  assert.deepEqual(opened[0].vmIds, ["a", "c"]);
  assert.deepEqual(opened[1].vmIds, ["b"]);
  assert.equal(opened[0].usedVcpu, 24);
  assert.equal(opened[0].usedRamGb, 24);
});

test("billing walks START to STOP and ignores VM createdAt and migrations", () => {
  const vm = {
    _id: "vm-1",
    name: "lab-box",
    tenant: "tenant-1",
    tenantName: "CSE Lab 1",
    state: "Stopped",
    vcpu: 2,
    ramGb: 4,
    osImage: "Ubuntu 22.04 LTS",
    hostName: "Host-1",
    createdAt: new Date("2000-01-01T00:00:00.000Z"),
  };
  const start = Date.parse("2026-06-01T00:00:00.000Z");
  const events = [
    { type: "CREATE", timestamp: new Date(start) },
    { type: "START", timestamp: new Date(start + 60 * 60 * 1000) },
    { type: "MIGRATE", timestamp: new Date(start + 90 * 60 * 1000) },
    { type: "STOP", timestamp: new Date(start + 3 * 60 * 60 * 1000) },
  ];

  const intervals = intervalsForEvents(events, start + 10 * 60 * 60 * 1000);
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].end - intervals[0].start, 2 * 60 * 60 * 1000);

  const bill = billOneVm(vm, events, start + 10 * 60 * 60 * 1000);
  assert.equal(bill.vcpuHours, 4);
  assert.equal(bill.ramGbHours, 8);
  assert.equal(bill.vcpuCost, 12);
  assert.equal(bill.ramCost, 4);
  assert.equal(bill.totalCost, 16);
  assert.equal(bill.totalCostPrecise, "16.0000");
  assert.equal(bill.totalCostSummary, "16.00");
});

test("an unmatched START is billed through now, including fractional rupees", () => {
  const start = Date.parse("2026-06-01T00:00:00.000Z");
  const now = start + 1000;
  const vm = {
    _id: "vm-2",
    name: "tick",
    tenant: "tenant-1",
    tenantName: "CSE Lab 1",
    state: "Running",
    vcpu: 2,
    ramGb: 4,
  };
  const bill = billOneVm(vm, [{ type: "START", timestamp: new Date(start) }], now);
  assert.equal(bill.runningSeconds, 1);
  assert.equal(bill.totalCostPrecise, "0.0022");
});
