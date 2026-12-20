import { Router } from "express";
import { TelemetrySnapshot } from "../models/TelemetrySnapshot.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../services/http.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const history = await TelemetrySnapshot.find().sort({ takenAt: -1 }).limit(24);
    const latest = history[0] || null;
    res.json({
      latest: latest
        ? { takenAt: latest.takenAt, hosts: latest.hosts }
        : { takenAt: null, hosts: [] },
      history: history
        .slice()
        .reverse()
        .map((row) => ({ takenAt: row.takenAt, hosts: row.hosts })),
    });
  })
);

export default router;
