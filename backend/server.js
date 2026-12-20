import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import cors from "cors";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import {
  CPU_OVERCOMMIT_RATIO,
  HOST_POWER_IDLE_WATTS,
  OS_IMAGES,
  PHYSICAL_CORES_PER_HOST,
  PLACEMENT_POLICIES,
  PROBLEM_ID,
  RAM_GB_PER_HOST,
  RAM_RATE_PER_GB_HOUR,
  ROLL_NO,
  SLA_RISK_THRESHOLD,
  VCPU_PER_HOST,
  VCPU_RATE_PER_HOUR,
} from "./config/systemParams.js";
import { publicUser, signToken } from "./middleware/auth.js";
import { EventLog } from "./models/EventLog.js";
import { User } from "./models/User.js";
import { VirtualMachine } from "./models/VirtualMachine.js";
import adminRoutes from "./routes/admin.js";
import authRoutes from "./routes/auth.js";
import billingRoutes from "./routes/billing.js";
import eventRoutes from "./routes/events.js";
import hostRoutes from "./routes/hosts.js";
import telemetryRoutes from "./routes/telemetry.js";
import vmRoutes from "./routes/vms.js";
import { buildBill } from "./services/billing.js";
import { seedDatabase } from "./services/seed.js";
import { presentEvent, presentVm } from "./services/telemetry.js";

/**
 * Canonical demo directory. The original seeder may still insert the ABES
 * addresses on an empty database; alignDemoAccounts() rewrites them in place
 * so sample VMs stay attached to the same tenant ids.
 */
const DEMO_ACCOUNTS = [
  {
    legacyEmail: "admin@abes.ac.in",
    email: "admin@nimbuslab.io",
    password: "admin123",
    role: "admin",
    tenantName: "Cluster Admin",
  },
  {
    legacyEmail: "cse_lab1@abes.ac.in",
    email: "devops@nimbuslab.io",
    password: "tenant123",
    role: "tenant",
    tenantName: "DevOps Squad",
    legacyVm: "cse-web-01",
    vmName: "devops-web-01",
  },
  {
    legacyEmail: "project_alpha@abes.ac.in",
    email: "ailab@nimbuslab.io",
    password: "tenant123",
    role: "tenant",
    tenantName: "AI Research Lab",
    legacyVm: "alpha-api-01",
    vmName: "ailab-api-01",
  },
];

function jwtSecret() {
  return process.env.JWT_SECRET || "nimbuslab_secret_2026";
}

function withTenantId(user) {
  return { ...publicUser(user), tenantId: String(user._id) };
}

/** Every tenant-scoped read uses req.user.tenantId, never a client-supplied id. */
async function requireTenantScope(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    const payload = jwt.verify(token, jwtSecret());
    const user = await User.findById(payload.id);
    if (!user) return res.status(401).json({ error: "Authentication required" });
    req.user = withTenantId(user);
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

function tenantFilter(user) {
  if (user.role === "admin") return {};
  return { tenant: user.tenantId };
}

async function alignDemoAccounts() {
  for (const account of DEMO_ACCOUNTS) {
    let user = await User.findOne({ email: account.email });
    const legacy = await User.findOne({ email: account.legacyEmail });

    if (!user && legacy) {
      legacy.email = account.email;
      legacy.role = account.role;
      legacy.tenantName = account.tenantName;
      await legacy.save();
      user = legacy;
    } else if (!user) {
      user = await User.create({
        email: account.email,
        passwordHash: await bcrypt.hash(account.password, 10),
        role: account.role,
        tenantName: account.tenantName,
      });
    } else {
      user.role = account.role;
      user.tenantName = account.tenantName;
      await user.save();
      if (legacy && String(legacy._id) !== String(user._id)) {
        await VirtualMachine.updateMany({ tenant: legacy._id }, { $set: { tenant: user._id, tenantName: account.tenantName } });
        await EventLog.updateMany({ tenant: legacy._id }, { $set: { tenant: user._id, tenantName: account.tenantName } });
        await User.deleteOne({ _id: legacy._id });
      }
    }

    await VirtualMachine.updateMany({ tenant: user._id }, { $set: { tenantName: account.tenantName } });
    await EventLog.updateMany({ tenant: user._id }, { $set: { tenantName: account.tenantName } });

    if (account.legacyVm) {
      const vm = await VirtualMachine.findOne({ tenant: user._id, name: account.legacyVm });
      if (vm) {
        vm.name = account.vmName;
        vm.tenantName = account.tenantName;
        await vm.save();
        await EventLog.updateMany(
          { vm: vm._id },
          { $set: { vmName: account.vmName, tenantName: account.tenantName, tenant: user._id } }
        );
      }
    }
  }
  console.log("Demo accounts ready: admin@nimbuslab.io, devops@nimbuslab.io, ailab@nimbuslab.io.");
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

/**
 * Prefer the platform-injected commit (Render sets GIT_COMMIT).
 * Otherwise ask the local checkout. A machine without git, or a folder
 * that is not a repository yet, falls through to "latest".
 */
export function resolveCommit() {
  const fromEnv = process.env.GIT_COMMIT && String(process.env.GIT_COMMIT).trim();
  if (fromEnv) return fromEnv;

  try {
    const candidates = [process.cwd(), path.resolve(process.cwd(), ".."), path.resolve(__dirname, "..")];
    for (const dir of candidates) {
      try {
        const out = execSync("git rev-parse --short HEAD", {
          cwd: dir,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
          timeout: 2000,
        }).trim();
        if (out) return out;
      } catch {
        // Not a git checkout in this directory. Try the next candidate.
      }
    }
  } catch {
    // git itself may be missing. The health check must still return 200.
  }
  return "latest";
}

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (req, res) => {
  res.status(200).json({
    roll_no: ROLL_NO,
    problem: PROBLEM_ID,
    commit: resolveCommit(),
  });
});

app.get("/", (req, res) => {
  res.json({ service: "NimbusLab", health: "/health" });
});

/** Public catalogue so the launch form stays aligned with systemParams.js. */
app.get("/api/meta", (req, res) => {
  res.json({
    osImages: OS_IMAGES,
    vcpuPerHost: VCPU_PER_HOST,
    ramGbPerHost: RAM_GB_PER_HOST,
    physicalCoresPerHost: PHYSICAL_CORES_PER_HOST,
    overcommitRatio: CPU_OVERCOMMIT_RATIO,
    vcpuRatePerHour: VCPU_RATE_PER_HOUR,
    ramRatePerGbHour: RAM_RATE_PER_GB_HOUR,
    idleWattsPerHost: HOST_POWER_IDLE_WATTS,
    slaRiskThreshold: SLA_RISK_THRESHOLD,
    policies: PLACEMENT_POLICIES,
    problem: PROBLEM_ID,
  });
});

app.use("/api", (req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      error: "Database is not connected. Set MONGO_URI in backend/.env and restart the API.",
    });
  }
  return next();
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) return res.status(400).json({ error: "Email and password are required" });

    const isDemoAccount = DEMO_ACCOUNTS.some((account) => account.email === email);
    if (!isDemoAccount) return res.status(401).json({ error: "Invalid email or password" });

    const user = await User.findOne({ email });
    const matches = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!matches) return res.status(401).json({ error: "Invalid email or password" });
    return res.json({ token: signToken(user), user: withTenantId(user) });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/auth/me", requireTenantScope, (req, res) => {
  res.json({ user: req.user });
});

/**
 * These three GETs are registered before the routers so a tenant cannot fall
 * through to an unscoped query. Admin receives an empty filter and sees every tenant.
 */
app.get("/api/vms", requireTenantScope, async (req, res, next) => {
  try {
    const vms = await VirtualMachine.find(tenantFilter(req.user)).sort({ createdAt: -1 });
    return res.json({ vms: vms.map(presentVm) });
  } catch (error) {
    return next(error);
  }
});

app.get("/api/billing", requireTenantScope, async (req, res, next) => {
  try {
    const scope = tenantFilter(req.user);
    const vms = await VirtualMachine.find(scope);
    const events = await EventLog.find({ ...scope, vm: { $in: vms.map((vm) => vm._id) } }).sort({ timestamp: 1 });
    const eventsByVmId = new Map();
    for (const event of events) {
      const key = String(event.vm);
      if (!eventsByVmId.has(key)) eventsByVmId.set(key, []);
      eventsByVmId.get(key).push(event);
    }
    return res.json(buildBill(vms, eventsByVmId, Date.now()));
  } catch (error) {
    return next(error);
  }
});

app.get("/api/events", requireTenantScope, async (req, res, next) => {
  try {
    const recent = await EventLog.find(tenantFilter(req.user)).sort({ timestamp: -1 }).limit(200);
    recent.reverse();
    return res.json({ events: recent.map(presentEvent) });
  } catch (error) {
    return next(error);
  }
});

app.use("/api/auth", authRoutes);
app.use("/api/hosts", hostRoutes);
app.use("/api/vms", vmRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/telemetry", telemetryRoutes);
app.use("/api/events", eventRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err, req, res, next) => {
  if (err?.name === "CastError") {
    return res.status(400).json({ error: "Invalid id" });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  return res.status(status).json({ error: err.message || "Internal server error" });
});

const port = Number(process.env.PORT) || 5000;
app.listen(port, () => {
  console.log(`NimbusLab API listening on port ${port}`);
});

const mongoUri = process.env.MONGO_URI;
if (!mongoUri) {
  console.error("MONGO_URI is missing. Copy backend/.env.example to backend/.env and set your Atlas connection string.");
} else {
  mongoose
    .connect(mongoUri)
    .then(async () => {
      console.log("MongoDB connected.");
      await seedDatabase();
      await alignDemoAccounts();
      console.log("Seed check complete. Demo users are ready.");
    })
    .catch((error) => {
      console.error("Startup database error:", error.message);
    });
}
