import { Host } from "../models/Host.js";

/**
 * Conditional allocate: the update matches only when both free vCPU and free RAM
 * are large enough, so two concurrent launches cannot oversubscribe one host.
 * Receiving a running VM always marks the host Active (this is how a powered-off
 * host is woken).
 */
export async function allocateCapacity(hostId, vcpu, ramGb) {
  return Host.findOneAndUpdate(
    {
      _id: hostId,
      $expr: {
        $and: [
          { $gte: [{ $subtract: ["$totalVcpu", "$usedVcpu"] }, vcpu] },
          { $gte: [{ $subtract: ["$totalRamGb", "$usedRamGb"] }, ramGb] },
        ],
      },
    },
    { $inc: { usedVcpu: vcpu, usedRamGb: ramGb }, $set: { status: "Active" } },
    { new: true }
  );
}

/** Give capacity back. Floors at zero so a double-release cannot go negative. */
export async function releaseCapacity(hostId, vcpu, ramGb) {
  return Host.findOneAndUpdate(
    { _id: hostId },
    [
      {
        $set: {
          usedVcpu: { $max: [0, { $subtract: ["$usedVcpu", vcpu] }] },
          usedRamGb: { $max: [0, { $subtract: ["$usedRamGb", ramGb] }] },
        },
      },
    ],
    { new: true }
  );
}
