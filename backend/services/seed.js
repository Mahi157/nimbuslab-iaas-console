/**
 * First-boot data so an evaluator can log in and see a live cloud.
 * Hosts, users, and sample VMs are created only when that collection is empty.
 * Host totals are refreshed from systemParams on every startup so an edit
 * of the central config is picked up after a restart, as long as current
 * usage still fits inside the new totals.
 */

import bcrypt from "bcryptjs";
import {
  CPU_OVERCOMMIT_RATIO,
  NUM_HOSTS,
  OS_IMAGES,
  PHYSICAL_CORES_PER_HOST,
  RAM_GB_PER_HOST,
  VCPU_PER_HOST,
} from "../config/systemParams.js";
import { Host } from "../models/Host.js";
import { User } from "../models/User.js";
import { VirtualMachine } from "../models/VirtualMachine.js";
import { logEvent } from "./events.js";
import { getPlacementPolicy } from "./settings.js";
import { recordTelemetry } from "./telemetry.js";

const DEMO_USERS = [
  { email: "admin@abes.ac.in", password: "admin123", role: "admin", tenantName: "ABES Cloud Ops" },
  { email: "cse_lab1@abes.ac.in", password: "tenant123", role: "tenant", tenantName: "CSE Lab 1" },
  { email: "project_alpha@abes.ac.in", password: "tenant123", role: "tenant", tenantName: "Project Alpha" },
];

async function seedHosts() {
  const existing = await Host.countDocuments();
  if (existing === 0) {
    const docs = [];
    for (let index = 1; index <= NUM_HOSTS; index += 1) {
      docs.push({
        name: `Host-${index}`,
        order: index,
        totalPhysicalCores: PHYSICAL_CORES_PER_HOST,
        totalVcpu: VCPU_PER_HOST,
        totalRamGb: RAM_GB_PER_HOST,
        usedVcpu: 0,
        usedRamGb: 0,
        status: "Active",
      });
    }
    await Host.insertMany(docs);
    console.log(`Seeded ${NUM_HOSTS} hosts (${PHYSICAL_CORES_PER_HOST} cores, ${VCPU_PER_HOST} vCPU at ${CPU_OVERCOMMIT_RATIO}x, ${RAM_GB_PER_HOST} GB RAM).`);
    return;
  }

  const hosts = await Host.find().sort({ order: 1 });
  for (const host of hosts) {
    const nextVcpu = VCPU_PER_HOST;
    const nextRam = RAM_GB_PER_HOST;
    if (host.usedVcpu <= nextVcpu && host.usedRamGb <= nextRam) {
      host.totalPhysicalCores = PHYSICAL_CORES_PER_HOST;
      host.totalVcpu = nextVcpu;
      host.totalRamGb = nextRam;
      await host.save();
    } else {
      console.warn(`${host.name} usage exceeds the edited systemParams totals, so its capacity was left unchanged.`);
    }
  }
}

async function seedUsers() {
  if ((await User.countDocuments()) > 0) return;
  for (const demo of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(demo.password, 10);
    await User.create({
      email: demo.email,
      passwordHash,
      role: demo.role,
      tenantName: demo.tenantName,
    });
  }
  console.log("Seeded admin@abes.ac.in / admin123, cse_lab1@abes.ac.in / tenant123, project_alpha@abes.ac.in / tenant123.");
}

async function seedSampleVms() {
  if ((await VirtualMachine.countDocuments()) > 0) return;

  const cse = await User.findOne({ email: "cse_lab1@abes.ac.in" });
  const alpha = await User.findOne({ email: "project_alpha@abes.ac.in" });
  const host1 = await Host.findOne({ name: "Host-1" });
  const host2 = await Host.findOne({ name: "Host-2" });
  if (!cse || !alpha || !host1 || !host2) return;

  const samples = [
    {
      name: "cse-web-01",
      vcpu: 2,
      ramGb: 4,
      osImage: OS_IMAGES[0],
      tenant: cse,
      host: host1,
      minutesAgo: 20,
    },
    {
      name: "alpha-api-01",
      vcpu: 4,
      ramGb: 8,
      osImage: OS_IMAGES[1],
      tenant: alpha,
      host: host2,
      minutesAgo: 12,
    },
  ];

  for (const sample of samples) {
    const startedAt = new Date(Date.now() - sample.minutesAgo * 60 * 1000);
    const vm = await VirtualMachine.create({
      name: sample.name,
      vcpu: sample.vcpu,
      ramGb: sample.ramGb,
      osImage: sample.osImage,
      tenant: sample.tenant._id,
      tenantName: sample.tenant.tenantName,
      host: sample.host._id,
      hostName: sample.host.name,
      state: "Running",
    });
    sample.host.usedVcpu += sample.vcpu;
    sample.host.usedRamGb += sample.ramGb;
    await sample.host.save();

    await logEvent({
      vm,
      type: "CREATE",
      host: sample.host,
      timestamp: startedAt,
      message: `Created ${vm.name} (${vm.vcpu} vCPU, ${vm.ramGb} GB, ${vm.osImage}).`,
    });
    await logEvent({
      vm,
      type: "START",
      host: sample.host,
      timestamp: new Date(startedAt.getTime() + 1000),
      message: `Started ${vm.name} on ${sample.host.name}.`,
    });
  }

  console.log("Seeded cse-web-01 (CSE Lab 1) and alpha-api-01 (Project Alpha), both Running.");
}

export async function seedDatabase() {
  await seedHosts();
  await seedUsers();
  await getPlacementPolicy();
  await seedSampleVms();
  await recordTelemetry();
}
