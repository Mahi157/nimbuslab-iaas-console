import { DEFAULT_PLACEMENT_POLICY, PLACEMENT_POLICIES } from "../config/systemParams.js";
import { SystemSetting } from "../models/SystemSetting.js";
import { fail } from "./http.js";

const POLICY_KEY = "placementPolicy";

export async function getPlacementPolicy() {
  const existing = await SystemSetting.findOne({ key: POLICY_KEY });
  if (existing && PLACEMENT_POLICIES.includes(existing.value)) return existing.value;
  if (!existing) {
    await SystemSetting.create({ key: POLICY_KEY, value: DEFAULT_PLACEMENT_POLICY });
  }
  return DEFAULT_PLACEMENT_POLICY;
}

export async function setPlacementPolicy(nextPolicy) {
  if (!PLACEMENT_POLICIES.includes(nextPolicy)) {
    throw fail(400, `Policy must be one of: ${PLACEMENT_POLICIES.join(", ")}`);
  }
  await SystemSetting.findOneAndUpdate(
    { key: POLICY_KEY },
    { key: POLICY_KEY, value: nextPolicy },
    { upsert: true, new: true }
  );
  return nextPolicy;
}

export async function togglePlacementPolicy() {
  const current = await getPlacementPolicy();
  const next = current === "Best-Fit" ? "First-Fit" : "Best-Fit";
  return setPlacementPolicy(next);
}
