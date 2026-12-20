import systemParams from "../config/systemParams.js";

/** JSON shapes returned by the API. Keeps routes free of formatting details. */

export function presentHost(host) {
  const freeVcpu = host.totalVcpu - host.usedVcpu;
  const freeRamGb = host.totalRamGb - host.usedRamGb;
  const cpuRatio = host.totalVcpu ? host.usedVcpu / host.totalVcpu : 0;
  const ramRatio = host.totalRamGb ? host.usedRamGb / host.totalRamGb : 0;
  return {
    id: String(host._id),
    name: host.name,
    physicalCores: host.totalPhysicalCores,
    totalVcpu: host.totalVcpu,
    usedVcpu: host.usedVcpu,
    freeVcpu,
    totalRamGb: host.totalRamGb,
    usedRamGb: host.usedRamGb,
    freeRamGb,
    status: host.status,
    cpuPercent: Math.round(cpuRatio * 1000) / 10,
    ramPercent: Math.round(ramRatio * 1000) / 10,
    slaRisk: host.status === "Active" && (cpuRatio >= systemParams.SLA_RISK_RATIO || ramRatio >= systemParams.SLA_RISK_RATIO),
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
    hostName: vm.hostName,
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
    hostName: event.hostName,
    fromHostName: event.fromHostName,
    toHostName: event.toHostName,
    message: event.message,
  };
}

export function presentUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    role: user.role,
    tenantName: user.tenantName,
  };
}
