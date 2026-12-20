import jwt from "jsonwebtoken";
import { User } from "../models/User.js";

function secret() {
  return process.env.JWT_SECRET || "nimbuslab_secret_2026";
}

export function signToken(user) {
  return jwt.sign(
    { id: String(user._id), role: user.role, email: user.email, tenantName: user.tenantName },
    secret(),
    { expiresIn: "12h" }
  );
}

export function publicUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    role: user.role,
    tenantName: user.tenantName,
  };
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });

  try {
    const payload = jwt.verify(token, secret());
    const user = await User.findById(payload.id);
    if (!user) return res.status(401).json({ error: "Authentication required" });
    req.user = publicUser(user);
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  return next();
}
