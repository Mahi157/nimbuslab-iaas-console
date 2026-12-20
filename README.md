# NimbusLab

## 1. Project Overview

**NimbusLab is a multi-tenant mini IaaS console for VM placement, live billing, and host consolidation.**

It is a hackathon Mini IaaS for Problem 1. A tenant logs in, launches a virtual machine, and the scheduler places it on one of four physical hosts. vCPU is overcommitted at 1.5× (16 cores become 24 vCPU). RAM is never overcommitted: a host holds at most 32 GB. The same console stops, starts, migrates, and terminates VMs, then bills them from an append-only event log.

Concepts demonstrated:

- IaaS virtualization with a hard RAM reservation and a CPU overcommit ratio
- Multi-tenancy and role-based access (admin versus tenant)
- First-Fit and Best-Fit placement, plus Best-Fit Decreasing consolidation
- Live migration and automatic migration when a stopped VM no longer fits its old host
- Event-sourced metering (START / STOP / TERMINATE), not `createdAt`
- Utilization telemetry, an SLA threshold, and a noisy-neighbor rebalancer
- A power model that estimates watts saved when empty hosts are powered off

## 2. System Parameters & Config Location

Every tunable constant is in **`backend/config/systemParams.js`**. Edit that file and restart the API. Billing rates are read on each request. Host capacity is copied onto the host documents at startup when the new totals still fit current usage. The live placement policy is stored in MongoDB so an admin toggle survives a refresh; the file only sets the default.

| Constant | Value | Meaning |
| --- | --- | --- |
| `ROLL_NO` | `YOUR_ROLL_NUMBER` | Returned by `GET /health` as `roll_no`. Replace this before evaluation. |
| `PROBLEM_ID` | `1` | Returned by `GET /health` as `problem`. |
| `NUM_HOSTS` | `4` | Host-1 through Host-4, seeded when the host collection is empty. |
| `PHYSICAL_CORES_PER_HOST` | `16` | Physical cores shown on each host card. |
| `RAM_GB_PER_HOST` | `32` | RAM cap. RAM is never overcommitted. |
| `CPU_OVERCOMMIT_RATIO` | `1.5` | vCPU overcommit only. |
| `VCPU_PER_HOST` | `24` | `round(16 × 1.5)`. Maximum vCPU on one host. |
| `DEFAULT_PLACEMENT_POLICY` | `Best-Fit` | Initial policy. Allowed values: `Best-Fit`, `First-Fit`. |
| `VCPU_RATE_PER_HOUR` | `3` | ₹3 per vCPU-hour. |
| `RAM_RATE_PER_GB_HOUR` | `0.50` | ₹0.50 per GB-hour. |
| `OS_IMAGES` | Ubuntu 22.04 LTS, Debian 12, CentOS Stream 9, Windows Server 2022, Alpine Linux 3.19 | Launch-form catalogue. |
| `HOST_POWER_IDLE_WATTS` | `200` | Watts saved per host powered off by consolidation. |
| `SLA_RISK_THRESHOLD` | `0.85` | 85% vCPU or 85% RAM flags SLA contention. |

`GET /api/meta` exposes the rates, image list, and limits to the console so the hourly price preview tracks this file.

## 3. What I Added Beyond the Spec

Three extra fleet features are wired through the admin controls and the audit log.

1. **Server consolidation with a power-saving estimator.** `POST /api/admin/consolidate` repacks every running VM with Best-Fit Decreasing bin-packing, opens a new host only when the already opened hosts cannot take the next VM, live-migrates anything that moves, and writes a `CONSOLIDATE_MIGRATE` event with the source and destination. Hosts left with no running VM are marked **Powered Off**. The response reports how many hosts were switched off and `hostsOff × 200 W`. The console shows that sentence in a banner. A second click reports that the pool is already packed.

2. **Host utilization telemetry and heatmap.** After seeding and after every launch, stop, start, terminate, migrate, consolidate, and rebalance, the API stores a snapshot of CPU% and RAM% for Host-1 through Host-4. `GET /api/telemetry` returns the latest snapshot plus a short history. The console paints a color grid: green, cyan, amber, then rose at the 85% SLA line, and slate when a host is powered off.

3. **Noisy-neighbor auto-rebalancer and SLA risk alert.** A host at or above 85% of its vCPU pool or 85% of its RAM shows an **SLA Risk** badge. `POST /api/admin/rebalance` picks the hottest host, chooses its highest-load running VM, and live-migrates that VM to the least-loaded other host that can fit it (waking a powered-off host only if no active host has room). The move is a `MIGRATE` event whose message explains the SLA move. If nothing is over the line, the API says the fleet is healthy. If the hot VM fits nowhere else, it returns HTTP 400 and changes nothing.

## 4. Tech Stack

**Backend** (`/backend`): Node.js, Express, Mongoose, MongoDB Atlas (`MONGO_URI`), `cors`, `jsonwebtoken`, `bcryptjs` for the demo passwords, and `dotenv`.

**Frontend** (`/frontend`): React 18, Vite, Tailwind CSS. The console talks to `import.meta.env.VITE_API_URL` or `http://localhost:5000` (`frontend/src/config.js`).

**Data:** `User`, `Host`, `VirtualMachine`, `EventLog`, `TelemetrySnapshot`, and `SystemSetting` (the live placement policy).

Placement and billing are pure functions in `backend/services/placement.js` and `backend/services/billing.js`. `npm test` inside `backend` checks Best-Fit, First-Fit, wake-on-demand, the exact rejection sentences, Best-Fit Decreasing, and event-log billing without a database.

## 5. Setup and Run

Requirements: Node.js 18 or newer, and a MongoDB Atlas URI (or any MongoDB replica/standalone URI).

From the project root in PowerShell:

```powershell
cd backend
copy .env.example .env
# Edit .env and set MONGO_URI. Set ROLL_NO in backend/config/systemParams.js.
npm install
npm start
```

In a second terminal:

```powershell
cd frontend
copy .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. The API listens on port 5000 unless `PORT` is set.

```powershell
cd backend
npm test
```

On first connection the API seeds four Active hosts, three users, and two running sample VMs (`devops-web-01` for DevOps Squad on Host-1, `ailab-api-01` for AI Research Lab on Host-2), plus matching CREATE and START events dated in the past so the bill is already non-zero. Startup then rewrites any older ABES demo rows to these accounts. Seeding does not duplicate data on the next restart.

`GET /health` does not need the database. It returns HTTP 200:

```json
{ "roll_no": "YOUR_ROLL_NUMBER", "problem": 1, "commit": "latest" }
```

`commit` is `process.env.GIT_COMMIT` when that variable is set. Otherwise the process tries `git rev-parse --short HEAD` and, if git is missing or the folder is not a repository, uses `latest`.

## 6. API Reference

Demo accounts used by the seeder, the one-click login buttons, and the sample VMs:

| Role | Workspace | Email | Password |
| --- | --- | --- | --- |
| Admin | Cluster Admin | `admin@nimbuslab.io` | `admin123` |
| Tenant | DevOps Squad | `devops@nimbuslab.io` | `tenant123` |
| Tenant | AI Research Lab | `ailab@nimbuslab.io` | `tenant123` |

`devops-web-01` belongs to DevOps Squad. `ailab-api-01` belongs to AI Research Lab.

Tenant isolation is enforced on the server. `GET /api/vms`, `GET /api/billing`, and `GET /api/events` build their Mongo filter from `req.user.tenantId` (the signed-in user's id). A tenant never receives another tenant's VMs, event rows, or bill. Cluster Admin is the only role that receives an empty filter and therefore sees every tenant. The console hides policy toggle, Consolidate Hosts, Auto-Rebalance SLA, and the Migrate control for tenants and shows an **Isolated Tenant Workspace** pill instead.

| Method | Path | Who | Behavior |
| --- | --- | --- | --- |
| GET | `/health` | Public | Exact roll number, problem `1`, and commit. |
| GET | `/api/meta` | Public | Images, rates, host limits, SLA threshold. |
| POST | `/api/auth/login` | Public | Body `{ email, password }`. Returns JWT and profile. |
| GET | `/api/auth/me` | User | Current profile. |
| GET | `/api/auth/tenants` | User | Admin sees every tenant. A tenant sees only itself. |
| GET | `/api/hosts` | User | Four hosts with `usedVcpu`, `freeVcpu`, `usedRamGb`, `freeRamGb`, `physicalCores`, `status`, and the active placement policy. |
| PATCH | `/api/admin/policy` | Admin | Body `{ "policy": "Best-Fit" }` or `{ "policy": "First-Fit" }`. |
| POST | `/api/vms` | User | Body `{ name, vcpu, ramGb, osImage, tenantId? }`. Creates a **Running** VM, reserves capacity, writes CREATE and START. Admin may set `tenantId`. |
| GET | `/api/vms` | User | Filtered by `req.user.tenantId`. Admin sees every VM. |
| PATCH | `/api/vms/:id/state` | Owner or admin | Body `{ "state": "Stopped" \| "Running" \| "Terminated" }`. |
| POST | `/api/vms/:id/migrate` | Admin | Body `{ targetHostId }`. Running VMs only. |
| GET | `/api/billing` | User | Event-log bill filtered by `req.user.tenantId`. Admin sees every tenant. |
| GET | `/api/events` | User | Audit trail filtered by `req.user.tenantId`. Admin sees every tenant. |
| GET | `/api/telemetry` | User | Latest heatmap snapshot and recent history. |
| POST | `/api/admin/consolidate` | Admin | Best-Fit Decreasing pack, power-off, watts saved. |
| POST | `/api/admin/rebalance` | Admin | Move the hottest VM off an SLA-risk host. |

Placement considers **Active** hosts first. A **Powered Off** host is woken only when no Active host has both enough free vCPU and enough free RAM. Best-Fit minimizes `(freeVcpu - vcpu) + (freeRamGb - ramGb)` among hosts that fit. First-Fit takes the earliest Host-1 … Host-4 that fits.

Failures use HTTP 400 and `{ "error": "..." }`. Examples:

- `Placement Rejected: No single host has 16 GB free RAM available (max available: 12 GB on Host-2)`
- `Placement Rejected: No host has 12 free vCPUs available`
- `Migration Rejected: VM is not Running`
- `Migration Rejected: target host is the current host`
- `Migration Rejected: Host-3 does not have 8 GB free RAM available (free: 4 GB)`

Stop frees vCPU and RAM and keeps `hostId`. Start uses that host when it still fits, including waking it if consolidation had powered it off. If it does not fit, the VM is migrated with the active policy, then started, and the response explains the automatic move. Terminate frees capacity only when the VM was Running, then writes TERMINATE.

Billing never reads `createdAt`. Each START opens an interval. The next STOP or TERMINATE closes it. MIGRATE and CONSOLIDATE_MIGRATE leave the clock running. An unmatched START is closed at `Date.now()`, so the four-decimal rupee figure moves between polls. Cost for an interval is `hours × ((vcpu × 3) + (ramGb × 0.50))`. Each row includes `runningSeconds`, `vcpuHours`, `ramGbHours`, `vcpuCost`, `ramCost`, `totalCost` (4 decimal places), `totalCostPrecise`, and `totalCostSummary` (2 decimal places).

## 7. Demo Credentials and Evaluator Walkthrough

The accounts are listed in Section 6. The login card has one-click buttons for Cluster Admin, DevOps Squad, and AI Research Lab. After login the console has three tabs: Compute & Hosts, Metering & Billing, and Cluster Telemetry. Suggested pass:

1. Open `GET /health` and confirm `roll_no`, `problem`, and `commit`.
2. Sign in as DevOps Squad. The VM table shows only `devops-web-01`. The bill and event log contain only that tenant. AI Research Lab’s VM is absent, and the header shows **Isolated Tenant Workspace** with no cluster controls.
3. Sign in as Cluster Admin (`admin@nimbuslab.io`). Both sample VMs are visible, with a Tenant column, plus policy toggle, Consolidate Hosts, Auto-Rebalance SLA, and Migrate. The health pill shows the roll number and commit.
4. Launch a VM that cannot fit, for example 16 GB RAM on a host pool you have already filled, and read the red placement sentence.
5. Launch a small VM (2 vCPU, 2 GB). The banner names the host and the policy (Best-Fit or First-Fit).
6. Toggle **Policy: Best-Fit** to First-Fit and launch another VM to see the other scheduler.
7. Stop a VM and confirm its host’s free RAM and free vCPU jump. Start it again.
8. As admin, fill the original host, then start a stopped VM that used to live there. The response says it auto-migrated because the original host lacked capacity. The log shows MIGRATE then START.
9. Use **Migrate** on a running VM and pick another host. The same host, a stopped VM, or a host without room returns HTTP 400.
10. Watch **Accrued** and the billing panel. Figures are four decimal places and increase while the VM is Running. They freeze after Stop.
11. Click **Consolidate Hosts (Save Power)**. Sample VMs pack onto the earliest hosts. Empty hosts go **Powered Off**. The banner reports hosts powered off and watts saved (200 W each).
12. Launch a VM at 21 vCPU or 28 GB so one host crosses 85%. The card and heatmap show **SLA Risk**. Click **Auto-Rebalance SLA** and confirm the hottest VM moved.
13. Terminate a VM. A running terminate frees the host and closes the bill at the TERMINATE timestamp.

## 8. Deployment

**API (Render or any Node host)**

- Root directory: `backend`
- Build command: `npm install`
- Start command: `npm start`
- Environment: `MONGO_URI`, `JWT_SECRET`, `PORT` (injected by the host), and `GIT_COMMIT` (short SHA so `/health` does not depend on a local `.git` directory)
- Atlas network access must allow the host. The database name in the URI can be `nimbuslab`.

**Console**

- Root directory: `frontend`
- Build command: `npm install && npm run build`
- Publish the `frontend/dist` folder as a static site.
- Set `VITE_API_URL` to the public API origin, with no trailing slash, **before** the build. Vite inlines it at build time.
- The API enables CORS for the browser console.

JWT lifetime is 12 hours. The signing secret is `JWT_SECRET` or, if unset, `nimbuslab_secret_2026`. Do not commit `backend/.env` or `frontend/.env`. Both `.env.example` files list the variables.
