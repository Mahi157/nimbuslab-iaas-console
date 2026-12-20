import bcrypt from "bcryptjs";
import { Router } from "express";
import { User } from "../models/User.js";
import { publicUser, requireAuth, signToken } from "../middleware/auth.js";
import { asyncHandler, fail } from "../services/http.js";

const router = Router();

async (req, res) => {
  try {
    const email = (req.body.email || "").trim().toLowerCase();
    const password = req.body.password || "";

    if (!email || !password) {
      return res
        .status(400)
        .json({ error: "Email and password are required." });
    }

    let user = await User.findOne({ email });

    if (!user) {
      if (!email.endsWith("@gmail.com") && !email.endsWith("@abes.ac.in")) {
        return res
          .status(400)
          .json({ error: "Use a @gmail.com or @abes.ac.in email." });
      }
      if (password.length < 8) {
        return res
          .status(400)
          .json({ error: "Password must be at least 8 characters." });
      }
      const prefix = email.split("@")[0];
      user = await User.create({
        email,
        password,
        role: "tenant",
        tenantName: prefix.charAt(0).toUpperCase() + prefix.slice(1),
      });
    } else if (user.password !== password) {
      return res.status(401).json({ error: "Invalid password." });
    }

    const secret = process.env.JWT_SECRET || "nimbuslab_secret_2026";
    const token = jwt.sign(
      {
        userId: user._id,
        email: user.email,
        role: user.role,
        tenantId: user._id.toString(),
        tenantName: user.tenantName,
      },
      secret,
      { expiresIn: "24h" },
    );

    return res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        tenantId: user._id.toString(),
        tenantName: user.tenantName,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  }),
);

router.get(
  "/tenants",
  requireAuth,
  asyncHandler(async (req, res) => {
    const filter = req.user.role === "admin" ? {} : { _id: req.user.id };
    const users = await User.find(filter).sort({ tenantName: 1 });
    res.json({
      tenants: users.map((user) => ({
        id: String(user._id),
        email: user.email,
        role: user.role,
        tenantName: user.tenantName,
      })),
    });
  }),
);

export default router;
