import { Router } from "express";
import { EventLog } from "../models/EventLog.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../services/http.js";
import { presentEvent } from "../services/telemetry.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = req.user.role === "admin" ? {} : { tenant: req.user.id };
    const recent = await EventLog.find(filter).sort({ timestamp: -1 }).limit(200);
    recent.reverse();
    res.json({ events: recent.map(presentEvent) });
  })
);

export default router;
