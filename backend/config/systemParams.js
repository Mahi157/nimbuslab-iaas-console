/**
 * NimbusLab — the one file evaluators should edit.
 *
 * Every capacity, rate, image, and policy default lives here.
 * Billing reads these rates on every request, so a restart picks up price changes.
 * Host capacity is copied onto host documents during startup seeding
 * (see services/seed.js) so placement uses the same numbers.
 *
 * RAM is never overcommitted. Only vCPU is multiplied by CPU_OVERCOMMIT_RATIO.
 */

export const ROLL_NO = "2500320100674";
export const PROBLEM_ID = 1;

export const NUM_HOSTS = 4;
export const PHYSICAL_CORES_PER_HOST = 16;
export const RAM_GB_PER_HOST = 32;

/** 16 physical cores × 1.5 = 24 vCPU. RAM stays capped at RAM_GB_PER_HOST. */
export const CPU_OVERCOMMIT_RATIO = 1.5;
export const VCPU_PER_HOST = Math.round(
  PHYSICAL_CORES_PER_HOST * CPU_OVERCOMMIT_RATIO,
);

/** "Best-Fit" or "First-Fit". Admins can switch the live policy without a restart. */
export const DEFAULT_PLACEMENT_POLICY = "Best-Fit";
export const PLACEMENT_POLICIES = ["Best-Fit", "First-Fit"];

/** ₹ per vCPU-hour and ₹ per GB-hour. Used only by the event-log biller. */
export const VCPU_RATE_PER_HOUR = 3;
export const RAM_RATE_PER_GB_HOUR = 0.5;

export const OS_IMAGES = [
  "Ubuntu 22.04 LTS",
  "Debian 12",
  "CentOS Stream 9",
  "Windows Server 2022",
  "Alpine Linux 3.19",
];

/** Idle draw of one host. Consolidation reports hostsOff × this value. */
export const HOST_POWER_IDLE_WATTS = 200;

/**
 * A host at or above this share of its vCPU pool or its RAM is an SLA risk.
 * 0.85 means 85%. The noisy-neighbor rebalancer uses the same cutoff.
 */
export const SLA_RISK_THRESHOLD = 0.85;
