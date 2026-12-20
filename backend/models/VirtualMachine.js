import mongoose from "mongoose";

const virtualMachineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    vcpu: { type: Number, required: true },
    ramGb: { type: Number, required: true },
    osImage: { type: String, required: true },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    tenantName: { type: String, required: true },
    host: { type: mongoose.Schema.Types.ObjectId, ref: "Host", default: null },
    hostName: { type: String, default: "" },
    state: {
      type: String,
      enum: ["Running", "Stopped", "Terminated"],
      required: true,
    },
    /** Short lock so two clicks cannot start or stop the same VM twice. */
    transitioning: { type: Boolean, default: false },
  },
  { timestamps: true }
);

virtualMachineSchema.index(
  { tenant: 1, name: 1 },
  {
    unique: true,
    partialFilterExpression: { state: { $in: ["Running", "Stopped"] } },
  }
);

export const VirtualMachine = mongoose.model("VirtualMachine", virtualMachineSchema);
