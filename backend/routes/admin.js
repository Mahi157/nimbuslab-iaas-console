import { Router } from "express";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { consolidateFleet, rebalanceFleet } from "../services/fleet.js";
import { asyncHandler } from "../services/http.js";
import { setPlacementPolicy, togglePlacementPolicy } from "../services/settings.js";

const router = Router();

router.use(requireAuth, requireAdmin);

router.patch(
  "/policy",
  asyncHandler(async (req, res) => {
    const requested = req.body?.policy;
    const policy = requested ? await setPlacementPolicy(requested) : await togglePlacementPolicy();
    res.json({
      placementPolicy: policy,
      message: `Placement policy is now ${policy}.`,
    });
  })
);

router.post(
  "/consolidate",
  asyncHandler(async (req, res) => {
    res.json(await consolidateFleet());
  })
);

router.post(
  "/rebalance",
  asyncHandler(async (req, res) => {
    res.json(await rebalanceFleet(req.user));
  })
);

export default router;
