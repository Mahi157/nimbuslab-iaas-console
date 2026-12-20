import mongoose from "mongoose";

/** One fleet-wide utilization sample, written after every VM mutation and at seed. */
const telemetrySnapshotSchema = new mongoose.Schema({
  takenAt: { type: Date, required: true, default: Date.now },
  hosts: [
    {
      hostId: { type: mongoose.Schema.Types.ObjectId, ref: "Host" },
      name: String,
      status: String,
      usedVcpu: Number,
      totalVcpu: Number,
      usedRamGb: Number,
      totalRamGb: Number,
      cpuPercent: Number,
      ramPercent: Number,
      slaRisk: Boolean,
    },
  ],
});

export const TelemetrySnapshot = mongoose.model("TelemetrySnapshot", telemetrySnapshotSchema);
