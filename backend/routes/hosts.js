import { Router } from "express";
import { Host } from "../models/Host.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../services/http.js";
import { getPlacementPolicy } from "../services/settings.js";
import { presentHost } from "../services/telemetry.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const policy = await getPlacementPolicy();
    const hosts = await Host.find().sort({ order: 1 });
    res.json({
      placementPolicy: policy,
      hosts: hosts.map((host) => presentHost(host, policy)),
    });
  })
);

export default router;
