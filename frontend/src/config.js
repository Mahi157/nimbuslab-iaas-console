/** API origin. Set VITE_API_URL in frontend/.env when the API is not on localhost:5000. */
export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

/**
 * Used only until GET /api/meta responds.
 * Keep these aligned with backend/config/systemParams.js.
 */
export const FALLBACK_META = {
  osImages: [
    "Ubuntu 22.04 LTS",
    "Debian 12",
    "CentOS Stream 9",
    "Windows Server 2022",
    "Alpine Linux 3.19",
  ],
  vcpuPerHost: 24,
  ramGbPerHost: 32,
  physicalCoresPerHost: 16,
  overcommitRatio: 1.5,
  vcpuRatePerHour: 3,
  ramRatePerGbHour: 0.5,
  slaRiskThreshold: 0.85,
  policies: ["Best-Fit", "First-Fit"],
};
