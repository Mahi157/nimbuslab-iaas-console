import { EventLog } from "../models/EventLog.js";

export async function logEvent({ vm, type, message = "", host = null, fromHost = null, toHost = null, timestamp = null }) {
  return EventLog.create({
    vm: vm._id,
    vmName: vm.name,
    tenant: vm.tenant,
    tenantName: vm.tenantName,
    type,
    message,
    host: host?._id || vm.host || null,
    hostName: host?.name || vm.hostName || "",
    fromHost: fromHost?._id || null,
    fromHostName: fromHost?.name || "",
    toHost: toHost?._id || null,
    toHostName: toHost?.name || "",
    timestamp: timestamp || new Date(),
  });
}
