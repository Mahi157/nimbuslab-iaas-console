import mongoose from "mongoose";

/**
 * A physical machine in the pool.
 * usedVcpu / usedRamGb count RUNNING VMs only. Stopped VMs keep host linked
 * but do not hold capacity. status flips to "Powered Off" only during consolidation.
 */
const hostSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    order: { type: Number, required: true },
    totalPhysicalCores: { type: Number, required: true },
    totalVcpu: { type: Number, required: true },
    totalRamGb: { type: Number, required: true },
    usedVcpu: { type: Number, required: true, default: 0 },
    usedRamGb: { type: Number, required: true, default: 0 },
    status: { type: String, enum: ["Active", "Powered Off"], default: "Active" },
  },
  { timestamps: true }
);

export const Host = mongoose.model("Host", hostSchema);
