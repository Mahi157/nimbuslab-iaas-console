import { Router } from "express";
import { VirtualMachine } from "../models/VirtualMachine.js";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../services/http.js";
import { presentVm } from "../services/telemetry.js";
import { changeVmState, createAndStartVm, migrateVm } from "../services/vmService.js";

const router = Router();

router.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = req.user.role === "admin" ? {} : { tenant: req.user.id };
    const vms = await VirtualMachine.find(filter).sort({ createdAt: -1 });
    res.json({ vms: vms.map(presentVm) });
  })
);

router.post(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await createAndStartVm(req.user, req.body || {});
    res.status(201).json(result);
  })
);

router.patch(
  "/:id/state",
  requireAuth,
  asyncHandler(async (req, res) => {
    const requested = req.body?.state || req.body?.action;
    const result = await changeVmState(req.user, req.params.id, requested);
    res.json(result);
  })
);

router.post(
  "/:id/migrate",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await migrateVm(req.user, req.params.id, req.body?.targetHostId);
    res.json(result);
  })
);

export default router;
