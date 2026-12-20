import mongoose from "mongoose";

/** Small key/value store. Today it only holds the live placement policy. */
const systemSettingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  value: { type: String, required: true },
});

export const SystemSetting = mongoose.model("SystemSetting", systemSettingSchema);
