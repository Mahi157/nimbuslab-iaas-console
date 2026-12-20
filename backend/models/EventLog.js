import mongoose from "mongoose";

/**
 * Append-only audit and billing source.
 * Runtime is derived from START → STOP/TERMINATE pairs. createdAt on the VM is never used.
 * MIGRATE and CONSOLIDATE_MIGRATE do not start or stop the clock.
 */
const eventLogSchema = new mongoose.Schema({
  vm: { type: mongoose.Schema.Types.ObjectId, ref: "VirtualMachine", required: true },
  vmName: { type: String, required: true },
  tenant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  tenantName: { type: String, required: true },
  type: {
    type: String,
    enum: ["CREATE", "START", "STOP", "TERMINATE", "MIGRATE", "CONSOLIDATE_MIGRATE"],
    required: true,
  },
  host: { type: mongoose.Schema.Types.ObjectId, ref: "Host", default: null },
  hostName: { type: String, default: "" },
  fromHost: { type: mongoose.Schema.Types.ObjectId, ref: "Host", default: null },
  fromHostName: { type: String, default: "" },
  toHost: { type: mongoose.Schema.Types.ObjectId, ref: "Host", default: null },
  toHostName: { type: String, default: "" },
  message: { type: String, default: "" },
  timestamp: { type: Date, required: true, default: Date.now },
});

eventLogSchema.index({ vm: 1, timestamp: 1 });
eventLogSchema.index({ timestamp: 1 });

export const EventLog = mongoose.model("EventLog", eventLogSchema);
