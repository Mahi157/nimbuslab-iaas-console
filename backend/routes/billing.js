import { Router } from "express";
import { EventLog } from "../models/EventLog.js";
import { VirtualMachine } from "../models/VirtualMachine.js";
import { requireAuth } from "../middleware/auth.js";
import { buildBill } from "../services/billing.js";
import { asyncHandler } from "../services/http.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = req.user.role === "admin" ? {} : { tenant: req.user.id };
    const vms = await VirtualMachine.find(filter);
    const events = await EventLog.find({ vm: { $in: vms.map((vm) => vm._id) } }).sort({ timestamp: 1 });
    const eventsByVmId = new Map();
    for (const event of events) {
      const key = String(event.vm);
      if (!eventsByVmId.has(key)) eventsByVmId.set(key, []);
      eventsByVmId.get(key).push(event);
    }
    res.json(buildBill(vms, eventsByVmId, Date.now()));
  })
);

export default router;
