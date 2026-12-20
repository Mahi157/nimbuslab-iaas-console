import { API_URL } from "./config.js";

const TOKEN_KEY = "nimbuslab_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = "GET", body, auth = true } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(auth && getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(`Cannot reach the NimbusLab API at ${API_URL}. Start the backend and check VITE_API_URL.`, 0);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error || data.message || `Request failed (${response.status})`, response.status);
  }
  return data;
}

export const api = {
  health: () => request("/health", { auth: false }),
  meta: () => request("/api/meta", { auth: false }),
  login: (email, password) => request("/api/auth/login", { method: "POST", body: { email, password }, auth: false }),
  me: () => request("/api/auth/me"),
  tenants: () => request("/api/auth/tenants"),
  hosts: () => request("/api/hosts"),
  vms: () => request("/api/vms"),
  billing: () => request("/api/billing"),
  events: () => request("/api/events"),
  telemetry: () => request("/api/telemetry"),
  createVm: (body) => request("/api/vms", { method: "POST", body }),
  setVmState: (id, state) => request(`/api/vms/${id}/state`, { method: "PATCH", body: { state } }),
  migrateVm: (id, targetHostId) => request(`/api/vms/${id}/migrate`, { method: "POST", body: { targetHostId } }),
  setPolicy: (policy) => request("/api/admin/policy", { method: "PATCH", body: policy ? { policy } : {} }),
  consolidate: () => request("/api/admin/consolidate", { method: "POST", body: {} }),
  rebalance: () => request("/api/admin/rebalance", { method: "POST", body: {} }),
};
