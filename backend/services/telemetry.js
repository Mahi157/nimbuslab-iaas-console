import { SLA_RISK_THRESHOLD } from "../config/systemParams.js";
import { Host } from "../models/Host.js";
import { TelemetrySnapshot } from "../models/TelemetrySnapshot.js";

export function utilization(host) {
  const cpuRatio = host.totalVcpu ? host.usedVcpu / host.totalVcpu : 0;
  const ramRatio = host.totalRamGb ? host.usedRamGb / host.totalRamGb : 0;
  const cpuPercent = Math.round(cpuRatio * 1000) / 10;
  const ramPercent = Math.round(ramRatio * 1000) / 10;
  const slaRisk =
    host.status === "Active" &&
    (cpuRatio >= SLA_RISK_THRESHOLD || ramRatio >= SLA_RISK_THRESHOLD);

  return { cpuRatio, ramRatio, cpuPercent, ramPercent, slaRisk };
}

export function presentHost(host, policy) {
  const stats = utilization(host);
  return {
    id: String(host._id),
    name: host.name,
    order: host.order,
    status: host.status,
    physicalCores: host.totalPhysicalCores,
    totalVcpu: host.totalVcpu,
    usedVcpu: host.usedVcpu,
    freeVcpu: host.totalVcpu - host.usedVcpu,
    totalRamGb: host.totalRamGb,
    usedRamGb: host.usedRamGb,
    freeRamGb: host.totalRamGb - host.usedRamGb,
    cpuPercent: stats.cpuPercent,
    ramPercent: stats.ramPercent,
    slaRisk: stats.slaRisk,
    placementPolicy: policy,
  };
}

export function presentVm(vm) {
  return {
    id: String(vm._id),
    name: vm.name,
    vcpu: vm.vcpu,
    ramGb: vm.ramGb,
    osImage: vm.osImage,
    tenantId: String(vm.tenant),
    tenantName: vm.tenantName,
    hostId: vm.host ? String(vm.host) : null,
    hostName: vm.hostName || "",
    state: vm.state,
    createdAt: vm.createdAt,
  };
}

export function presentEvent(event) {
  return {
    id: String(event._id),
    timestamp: event.timestamp,
    type: event.type,
    vmId: String(event.vm),
    vmName: event.vmName,
    tenantId: String(event.tenant),
    tenantName: event.tenantName,
    hostName: event.hostName || "",
    fromHostName: event.fromHostName || "",
    toHostName: event.toHostName || "",
    message: event.message || "",
  };
}

/** Persist a heatmap sample. The console polls GET /api/telemetry for the latest row. */
export async function recordTelemetry() {
  const hosts = await Host.find().sort({ order: 1 });
  const snapshot = await TelemetrySnapshot.create({
    takenAt: new Date(),
    hosts: hosts.map((host) => {
      const stats = utilization(host);
      return {
        hostId: host._id,
        name: host.name,
        status: host.status,
        usedVcpu: host.usedVcpu,
        totalVcpu: host.totalVcpu,
        usedRamGb: host.usedRamGb,
        totalRamGb: host.totalRamGb,
        cpuPercent: stats.cpuPercent,
        ramPercent: stats.ramPercent,
        slaRisk: stats.slaRisk,
      };
    }),
  });

  const count = await TelemetrySnapshot.countDocuments();
  if (count > 80) {
    const extra = await TelemetrySnapshot.find().sort({ takenAt: 1 }).limit(count - 80).select("_id");
    await TelemetrySnapshot.deleteMany({ _id: { $in: extra.map((row) => row._id) } });
  }

  return snapshot;
}
