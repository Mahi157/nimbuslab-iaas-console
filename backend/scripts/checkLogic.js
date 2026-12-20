/**
 * Offline checks for placement, billing, and consolidation.
 * Run from backend/: node scripts/checkLogic.js
 * Does not connect to MongoDB and does not invoke git.
 */
import { chooseHost, rejectionReason } from "../services/placement.js";
import { billableSeconds, buildBilling } from "../services/billing.js";
import { planBestFitDecreasing } from "../services/consolidation.js";

function assert(cond, message) {
  if (!cond) {
    console.error("FAIL:", message);
    process.exitCode = 1;
  } else {
    console.log("ok  ", message);
  }
}

function host(name, order, usedVcpu, usedRamGb, status = "Active") {
  return {
    _id: name,
    name,
    order,
    totalVcpu: 24,
    totalRamGb: 32,
    totalPhysicalCores: 16,
    usedVcpu,
    usedRamGb,
    status,
  };
}

const pool = [
  host("Host-1", 1, 2, 4),
  host("Host-2", 2, 4, 8),
  host("Host-3", 3, 0, 0),
  host("Host-4", 4, 0, 0),
];

const best = chooseHost(pool, { vcpu: 1, ramGb: 1, policy: "Best-Fit" });
assert(best.host.name === "Host-2", "Best-Fit puts a 1×1 VM on the tighter Host-2");

const first = chooseHost(pool, { vcpu: 1, ramGb: 1, policy: "First-Fit" });
assert(first.host.name === "Host-1", "First-Fit puts a 1×1 VM on Host-1");

const full = [
  host("Host-1", 1, 24, 32),
  host("Host-2", 2, 24, 20),
  host("Host-3", 3, 24, 32),
  host("Host-4", 4, 0, 0, "Powered Off"),
];
const woken = chooseHost(full, { vcpu: 2, ramGb: 2, policy: "First-Fit" });
assert(woken.waking && woken.host.name === "Host-4", "Wakes Powered Off Host-4 when Active hosts are full");

const ramBlocked = [
  host("Host-1", 1, 0, 22),
  host("Host-2", 2, 0, 24),
  host("Host-3", 3, 0, 20),
  host("Host-4", 4, 0, 22),
];
const ramReason = rejectionReason(ramBlocked, 2, 16);
assert(
  ramReason === "Placement Rejected: No single host has 16 GB free RAM available (max available: 12 GB on Host-3)",
  "RAM rejection names the best remaining host"
);

const cpuBlocked = [host("Host-1", 1, 20, 0), host("Host-2", 2, 16, 0)];
const cpuReason = rejectionReason(cpuBlocked, 12, 1);
assert(
  cpuReason === "Placement Rejected: No host has 12 free vCPUs available",
  "vCPU rejection uses the required sentence"
);

const t0 = new Date("2026-01-01T00:00:00.000Z");
const t1 = new Date("2026-01-01T01:00:00.000Z");
const events = [
  { type: "CREATE", timestamp: t0 },
  { type: "START", timestamp: new Date(t0.getTime() + 1) },
  { type: "MIGRATE", timestamp: new Date(t0.getTime() + 30 * 60 * 1000) },
  { type: "STOP", timestamp: t1 },
];
const seconds = billableSeconds(events, "Stopped", new Date("2026-01-01T05:00:00.000Z"));
assert(Math.abs(seconds - 3599.999) < 0.01 || Math.abs(seconds - 3600) < 1.1, `one hour billed across a migration (got ${seconds}s)`);

const open = billableSeconds(
  [{ type: "START", timestamp: t0 }],
  "Running",
  t1
);
assert(Math.abs(open - 3600) < 0.01, "open Running interval closes at now");

const ignoredCreated = billableSeconds(
  [{ type: "CREATE", timestamp: t0 }],
  "Running",
  t1
);
assert(ignoredCreated === 0, "createdAt-style CREATE alone is not billable");

const vm = {
  _id: "vm1",
  name: "web",
  tenant: "t1",
  tenantName: "CSE Lab 1",
  state: "Stopped",
  vcpu: 2,
  ramGb: 4,
  hostName: "Host-1",
};
const bill = buildBilling(
  [vm],
  [
    { vm: "vm1", type: "START", timestamp: t0 },
    { vm: "vm1", type: "STOP", timestamp: t1 },
  ],
  t1
);
assert(bill.vms[0].totalCost === "8.0000", `2 vCPU + 4 GB for 1h is ₹8.0000 (got ${bill.vms[0].totalCost})`);
assert(bill.summary.totalCost === "8.00", "summary is 2 decimal places");

const packedHosts = [1, 2, 3, 4].map((n) => host(`Host-${n}`, n, 0, 0));
const vms = [
  { _id: "a", name: "a", host: "Host-3", vcpu: 8, ramGb: 8 },
  { _id: "b", name: "b", host: "Host-4", vcpu: 8, ramGb: 8 },
  { _id: "c", name: "c", host: "Host-2", vcpu: 4, ramGb: 4 },
];
const bins = planBestFitDecreasing(packedHosts, vms);
const opened = bins.filter((bin) => bin.usedVcpu > 0);
assert(opened.length === 1 && opened[0].host.name === "Host-1", "BFD packs three VMs onto Host-1 only");

if (process.exitCode) {
  console.error("\nLogic checks failed.");
} else {
  console.log("\nAll logic checks passed.");
}
