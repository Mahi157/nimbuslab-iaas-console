import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, getToken, setToken } from "./api.js";
import { FALLBACK_META } from "./config.js";

const DEMOS = [
  { label: "Cluster Admin", email: "admin@nimbuslab.io", password: "admin123" },
  { label: "DevOps Squad", email: "devops@nimbuslab.io", password: "tenant123" },
  { label: "AI Research Lab", email: "ailab@nimbuslab.io", password: "tenant123" },
];

const TABS = [
  { id: "hosts", label: "Host Pool" },
  { id: "instances", label: "VM Instances" },
  { id: "optimizer", label: "Optimizer" },
  { id: "billing", label: "Metering & Audit" },
  { id: "telemetry", label: "Telemetry" },
];

const HASHES = new Set(["login", "hosts", "instances", "optimizer", "billing", "telemetry"]);

function readHash() {
  const value = window.location.hash.replace(/^#/, "");
  return HASHES.has(value) ? value : "";
}

/** Keep #login under the console so Back returns to the landing page. */
function seedConsoleHistory(dest) {
  window.history.replaceState(null, "", "#login");
  window.history.pushState(null, "", "#hosts");
  if (dest !== "hosts") window.history.pushState(null, "", `#${dest}`);
}

function rupee(value) {
  return `₹${Number(value || 0).toFixed(4)}`;
}

function duration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function eventWhere(event) {
  if (event.fromHostName && event.toHostName) return `${event.fromHostName} → ${event.toHostName}`;
  return event.hostName || "—";
}

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [health, setHealth] = useState(null);
  const [meta, setMeta] = useState(FALLBACK_META);
  const [hostPayload, setHostPayload] = useState({ placementPolicy: "Best-Fit", hosts: [] });
  const [vms, setVms] = useState([]);
  const [billing, setBilling] = useState(null);
  const [events, setEvents] = useState([]);
  const [telemetry, setTelemetry] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [banner, setBanner] = useState(null);
  const [consolidationResult, setConsolidationResult] = useState(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("hosts");
  const [email, setEmail] = useState("admin@nimbuslab.io");
  const [password, setPassword] = useState("");
  const [loginStep, setLoginStep] = useState(1);
  const [draft, setDraft] = useState({ name: "", vcpu: 2, ramGb: 4, osImage: FALLBACK_META.osImages[0], tenantId: "" });
  const [migrateTarget, setMigrateTarget] = useState({});
  const inflight = useRef(false);
  const logRef = useRef(null);
  const clearRef = useRef(() => {});

  const isAdmin = user?.role === "admin";

  clearRef.current = () => {
    setToken("");
    setUser(null);
    setBanner(null);
    setFormError("");
    setVms([]);
    setBilling(null);
    setEvents([]);
  };

  const refresh = useCallback(async () => {
    if (!getToken() || inflight.current) return;
    inflight.current = true;
    try {
      const [hosts, vmData, bill, log, tele, people] = await Promise.all([
        api.hosts(),
        api.vms(),
        api.billing(),
        api.events(),
        api.telemetry(),
        api.tenants(),
      ]);
      setHostPayload(hosts);
      setVms(vmData.vms || []);
      setBilling(bill);
      setEvents(log.events || []);
      setTelemetry(tele);
      setTenants(people.tenants || []);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) clearRef.current();
    } finally {
      inflight.current = false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.meta().then((data) => {
      if (cancelled) return;
      setMeta((current) => ({ ...current, ...data }));
      setDraft((current) => ({ ...current, osImage: current.osImage || data.osImages?.[0] }));
    }).catch(() => {});
    api.health().then((data) => {
      if (!cancelled) setHealth(data);
    }).catch(() => {
      if (!cancelled) setHealth({ error: true });
    });

    const hash = readHash();
    const authed = Boolean(getToken());
    if (authed && hash !== "login") {
      const dest = hash || "hosts";
      api.me().then((data) => {
        if (cancelled) return;
        setUser(data.user);
        setTab(dest);
        if (!hash) seedConsoleHistory("hosts");
        else seedConsoleHistory(dest);
      }).catch(() => {
        if (cancelled) return;
        setToken("");
        window.history.replaceState(null, "", "#login");
      }).finally(() => {
        if (!cancelled) setBooting(false);
      });
    } else {
      if (authed) setToken("");
      if (hash !== "login") window.history.replaceState(null, "", "#login");
      setBooting(false);
    }

    function onHashChange() {
      const next = readHash() || "login";
      if (next === "login") {
        if (getToken()) clearRef.current();
        return;
      }
      if (!getToken()) {
        window.history.replaceState(null, "", "#login");
        return;
      }
      setTab(next);
    }

    window.addEventListener("hashchange", onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  useEffect(() => {
    const healthTimer = setInterval(() => {
      api.health().then(setHealth).catch(() => setHealth({ error: true }));
    }, 8000);
    return () => clearInterval(healthTimer);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    refresh();
    const dataTimer = setInterval(refresh, 2000);
    return () => {
      clearInterval(dataTimer);
    };
  }, [user, refresh]);

  useEffect(() => {
    if (isAdmin && user && !draft.tenantId) {
      setDraft((current) => ({ ...current, tenantId: user.tenantId || user.id }));
    }
  }, [isAdmin, user, draft.tenantId]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [events, tab]);

  const billsById = useMemo(() => {
    const map = {};
    for (const row of billing?.vms || []) map[row.vmId] = row;
    return map;
  }, [billing]);

  const heatCells = telemetry?.latest?.hosts?.length ? telemetry.latest.hosts : hostPayload.hosts;
  const hourly = draft.vcpu * meta.vcpuRatePerHour + draft.ramGb * meta.ramRatePerGbHour;
  const online = health && !health.error;

  function selectTab(id) {
    if (window.location.hash === `#${id}`) {
      setTab(id);
      return;
    }
    window.location.hash = id;
  }

  async function onLogin(nextEmail, nextPassword) {
    setLoginBusy(true);
    setLoginError("");
    try {
      const result = await api.login(nextEmail, nextPassword);
      setToken(result.token);
      setUser(result.user);
      setBanner(null);
      setFormError("");
      setTab("hosts");
      setDraft((current) => ({ ...current, tenantId: result.user.tenantId || result.user.id || "" }));
      window.location.hash = "hosts";
    } catch (error) {
      setLoginError(error.message);
    } finally {
      setLoginBusy(false);
    }
  }

  function onLogout() {
    clearRef.current();
    if (window.location.hash !== "#login") window.location.hash = "login";
  }

  async function run(work, { form = false } = {}) {
    setBusy(true);
    if (form) setFormError("");
    try {
      const result = await work();
      if (result?.message) setBanner({ tone: "ok", text: result.message });
      await refresh();
      return result;
    } catch (error) {
      if (form) setFormError(error.message);
      else setBanner({ tone: "err", text: error.message });
      throw error;
    } finally {
      setBusy(false);
    }
  }

  function scrollToSection(event, id) {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  }

  if (booting) {
    return <div className="grid min-h-screen place-items-center bg-[#F8FAFC] text-sm text-slate-500">Loading</div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen scroll-smooth bg-[#F8FAFC] text-[#0F172A]">
        <header className="sticky top-4 z-50 mx-auto max-w-5xl px-3 sm:px-0">
          <nav className="flex flex-wrap items-center justify-between gap-3 rounded-full border border-slate-200/80 bg-white/85 px-4 py-3 shadow-sm backdrop-blur-md sm:px-6" aria-label="Main navigation">
            <a href="#top" onClick={(event) => scrollToSection(event, "top")} className="focus-ring flex items-center gap-2 rounded-full text-sm font-semibold">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#0D9488] text-sm font-bold text-white">N</span>
              NimbusLab
            </a>
            <div className="flex items-center gap-1 sm:gap-3">
              <a className="focus-ring rounded-full px-3 py-2 text-xs font-medium text-slate-600 hover:text-[#0F172A] sm:text-sm" href="#capabilities" onClick={(event) => scrollToSection(event, "capabilities")}>Capabilities</a>
              <a className="focus-ring rounded-full px-3 py-2 text-xs font-medium text-slate-600 hover:text-[#0F172A] sm:text-sm" href="#pricing" onClick={(event) => scrollToSection(event, "pricing")}>VM Pricing</a>
              <a className="focus-ring rounded-full px-3 py-2 text-xs font-medium text-slate-600 hover:text-[#0F172A] sm:text-sm" href="#signin" onClick={(event) => scrollToSection(event, "signin")}>Sign In</a>
            </div>
            <HealthPill health={health} online={online} />
          </nav>
        </header>

        <main id="top" className="mx-auto max-w-6xl px-4 pb-16 pt-16 md:px-6 md:pt-24">
          <section className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0D9488]">NimbusLab Cloud</p>
            <h1 className="mx-auto mt-4 max-w-4xl text-4xl font-semibold leading-tight tracking-[-0.04em] sm:text-5xl lg:text-6xl">
              Enterprise cloud infrastructure, simplified.
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-slate-600">
              Launch and manage resilient virtual machines on a transparent, intelligently orchestrated cloud.
            </p>
            <a href="#signin" onClick={(event) => scrollToSection(event, "signin")} className="btn-primary mt-7 inline-flex">Explore your workspace</a>
          </section>

          <section id="capabilities" className="scroll-mt-28 pt-16">
            <div className="grid gap-4 md:grid-cols-3">
              <Capability title="Deterministic Placement" text="Best-Fit and First-Fit scheduling place every workload with clarity." />
              <Capability title="Zero-Downtime Live Migration" text="Move running workloads between hosts without interrupting service." />
              <Capability title="Event-Sourced Metering" text="Auditable usage and billing, calculated from VM lifecycle events." />
            </div>
          </section>

          <section id="pricing" className="scroll-mt-28 pt-16">
            <div className="mb-6">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0D9488]">Simple, transparent pricing</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Only pay for the resources you use.</h2>
            </div>
            <div className="grid items-start gap-5 lg:grid-cols-[0.82fr_1.5fr]">
              <article tabIndex={0} className="surface h-full p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
                <h3 className="text-lg font-semibold">ABES Cloud rate card</h3>
                <p className="mt-1 text-sm text-slate-500">Transparent hourly rates, metered from event intervals.</p>
                <div className="mt-6 space-y-4">
                  <Rate label="Compute" value="₹3.00" unit="/ vCPU-hour" />
                  <Rate label="Memory" value="₹0.50" unit="/ GB RAM-hour" />
                </div>
                <p className="mt-6 rounded-xl border border-teal-100 bg-teal-50/70 px-4 py-3 text-sm text-teal-900">
                  <span className="font-semibold">1.5× CPU overcommit</span>
                  <span className="mt-1 block text-teal-800/80">Efficient capacity without compromising placement visibility.</span>
                </p>
              </article>
              <div className="grid gap-4 sm:grid-cols-3">
                <TierCard name="Nano Dev" vcpu="1 vCPU" ram="2 GB RAM" price="₹4.00/hr" onLaunch={(event) => scrollToSection(event, "signin")} />
                <TierCard name="Standard App" vcpu="4 vCPU" ram="8 GB RAM" price="₹16.00/hr" onLaunch={(event) => scrollToSection(event, "signin")} />
                <TierCard name="Compute Pro" vcpu="8 vCPU" ram="16 GB RAM" price="₹32.00/hr" onLaunch={(event) => scrollToSection(event, "signin")} />
              </div>
            </div>
          </section>

          <section id="signin" className="scroll-mt-28 pt-16">
            <div className="mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_20px_60px_rgba(15,23,42,0.07)] md:grid-cols-[0.8fr_1fr]">
              <div className="bg-gradient-to-br from-teal-50 to-slate-50 p-7 md:p-9">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0D9488]">Your cloud workspace</p>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight">Sign in to NimbusLab</h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">Access your isolated environment or manage the full cluster.</p>
              </div>
              <form
                className="p-7 md:p-9"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (loginStep === 1) {
                    setEmail(email.trim());
                    setLoginError("");
                    setLoginStep(2);
                    return;
                  }
                  onLogin(email.trim(), password);
                }}
              >
                {loginStep === 1 ? (
                  <>
                    <label className="block text-sm font-medium" htmlFor="email">Email</label>
                    <input id="email" className="field mt-1" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required autoFocus />
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1">
                      <span className="truncate text-sm font-medium">{email}</span>
                      <button type="button" className="focus-ring rounded-full px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50" onClick={() => { setLoginStep(1); setPassword(""); setLoginError(""); }}>Change</button>
                    </div>
                    <label className="mt-5 block text-sm font-medium" htmlFor="password">Password</label>
                    <input id="password" className="field mt-1" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoFocus />
                    <p className="mt-2 text-xs text-slate-500">Use at least 8 characters.</p>
                  </>
                )}
                {loginError && <p className="mt-3 text-sm text-[#B91C1C]" role="alert">{loginError}</p>}
                <button className="btn-primary mt-5 w-full" type="submit" disabled={loginBusy}>
                  {loginStep === 1 ? "Next" : loginBusy ? "Signing in" : "Sign in"}
                </button>
                <p className="mt-5 text-xs font-medium uppercase tracking-wide text-slate-500">One-click workspace access</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {DEMOS.map((demo) => (
                    <button key={demo.email} type="button" className="focus-ring rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-sm font-medium text-[#0F172A] hover:border-[#0D9488]" disabled={loginBusy} onClick={() => { setEmail(demo.email); onLogin(demo.email, demo.password); }}>
                      {demo.label}
                    </button>
                  ))}
                </div>
              </form>
            </div>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="sticky top-4 z-50 mx-auto max-w-7xl px-3 sm:px-6">
        <nav className="flex flex-wrap items-center justify-between gap-3 rounded-full border border-slate-200 bg-white/90 px-4 py-3 shadow-md backdrop-blur-md md:px-6" aria-label="Sections">
          <a href="#hosts" className="focus-ring flex items-center gap-2 rounded-full text-sm font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#0D9488] text-sm font-bold text-white">N</span>
            <span className="hidden sm:inline">NimbusLab</span>
          </a>
          <div className="flex flex-wrap justify-center gap-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? "page" : undefined}
              className={`focus-ring rounded-full px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm ${tab === item.id ? "bg-teal-50 text-teal-800" : "text-slate-500 hover:bg-slate-50 hover:text-[#0F172A]"}`}
              onClick={() => selectTab(item.id)}
            >
              {item.label}
            </button>
          ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <HealthPill health={health} online={online} />
            <span className="hidden rounded-full border border-[#E2E8F0] px-3 py-1 text-xs lg:inline">{user.tenantName}</span>
            <button type="button" className="btn-quiet h-8 px-3 text-xs" onClick={onLogout}>Sign out</button>
          </div>
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-6">
        {(tab === "hosts" || tab === "instances") && (
          <div className="space-y-6">
            {tab === "hosts" && <section>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Host Pool</h2>
                  <p className="metric text-xs text-slate-500">
                    {hostPayload.hosts[0]
                      ? `${hostPayload.hosts[0].physicalCores} physical cores · ${hostPayload.hosts[0].totalVcpu} vCPU · ${hostPayload.hosts[0].totalRamGb} GB RAM · ${meta.overcommitRatio}× overcommit`
                      : "Loading"}
                  </p>
                </div>
                <span className="rounded-full border border-[#E2E8F0] bg-white px-3 py-1.5 text-sm">Placement policy · {hostPayload.placementPolicy || "Best-Fit"}</span>
              </div>
              {banner && (
                <p className={`mt-3 rounded-md border px-3 py-2 text-sm ${banner.tone === "err" ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]" : "border-[#E2E8F0] bg-white text-[#0F172A]"}`} role="status">
                  {banner.text}
                </p>
              )}
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {hostPayload.hosts.map((host) => {
                  const cpu = host.totalVcpu ? (host.usedVcpu / host.totalVcpu) * 100 : 0;
                  const ram = host.totalRamGb ? (host.usedRamGb / host.totalRamGb) * 100 : 0;
                  const off = host.status === "Powered Off";
                  return (
                    <article key={host.id} tabIndex={0} className={`surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 p-4 ${off ? "opacity-60" : ""}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="metric font-medium">{host.name}</h3>
                          <p className="text-xs text-slate-500">{host.status}</p>
                          <p className="metric mt-1 text-[11px] text-slate-500">{host.physicalCores} physical cores · {host.totalVcpu} vCPU · {host.totalRamGb} GB RAM</p>
                        </div>
                        {host.slaRisk && <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] text-[#B91C1C]">SLA Risk</span>}
                      </div>
                      <Meter label="vCPU Allocation" used={host.usedVcpu} total={host.totalVcpu} unit="vCPU" ratio={cpu} />
                      <Meter label="Memory" used={host.usedRamGb} total={host.totalRamGb} unit="GB" ratio={ram} />
                      <p className="metric mt-3 text-[11px] text-slate-500">free {host.freeVcpu} vCPU · {host.freeRamGb} GB</p>
                    </article>
                  );
                })}
              </div>
            </section>}

            {tab === "instances" && <section className="surface p-4 md:p-5">
              <h2 className="text-lg font-semibold">Launch VM</h2>
              <form
                className="mt-4 grid gap-3 md:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(async () => {
                    const result = await api.createVm({
                      name: draft.name,
                      vcpu: Number(draft.vcpu),
                      ramGb: Number(draft.ramGb),
                      osImage: draft.osImage,
                      ...(isAdmin ? { tenantId: draft.tenantId } : {}),
                    });
                    setDraft((current) => ({ ...current, name: "" }));
                    return result;
                  }, { form: true }).catch(() => {});
                }}
              >
                <label className="text-sm font-medium md:col-span-2" htmlFor="vm-name">
                  Name
                  <input id="vm-name" className="field mt-1 font-normal" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required />
                </label>
                {isAdmin && (
                  <label className="text-sm font-medium md:col-span-2" htmlFor="vm-tenant">
                    Tenant
                    <select id="vm-tenant" className="field mt-1 font-normal" value={draft.tenantId} onChange={(event) => setDraft({ ...draft, tenantId: event.target.value })}>
                      {tenants.map((tenant) => (
                        <option key={tenant.id} value={tenant.id}>{tenant.tenantName}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="text-sm font-medium" htmlFor="vm-vcpu">
                  vCPU Allocation · <span className="metric">{draft.vcpu}</span>
                  <input id="vm-vcpu" className="focus-ring mt-2 w-full accent-[#0D9488]" type="range" min="1" max={meta.vcpuPerHost} value={draft.vcpu} onChange={(event) => setDraft({ ...draft, vcpu: Number(event.target.value) })} />
                  <input className="field metric mt-2 font-normal" type="number" min="1" max={meta.vcpuPerHost} aria-label="vCPU number" value={draft.vcpu} onChange={(event) => setDraft({ ...draft, vcpu: Number(event.target.value) })} />
                </label>
                <label className="text-sm font-medium" htmlFor="vm-ram">
                  Memory · <span className="metric">{draft.ramGb} GB</span>
                  <input id="vm-ram" className="focus-ring mt-2 w-full accent-[#0D9488]" type="range" min="1" max={meta.ramGbPerHost} value={draft.ramGb} onChange={(event) => setDraft({ ...draft, ramGb: Number(event.target.value) })} />
                  <input className="field metric mt-2 font-normal" type="number" min="1" max={meta.ramGbPerHost} aria-label="Memory GB" value={draft.ramGb} onChange={(event) => setDraft({ ...draft, ramGb: Number(event.target.value) })} />
                </label>
                <label className="text-sm font-medium md:col-span-2" htmlFor="vm-os">
                  Image
                  <select id="vm-os" className="field mt-1 font-normal" value={draft.osImage} onChange={(event) => setDraft({ ...draft, osImage: event.target.value })}>
                    {meta.osImages.map((image) => <option key={image}>{image}</option>)}
                  </select>
                </label>
                <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
                  <p className="metric text-sm">₹{hourly.toFixed(2)}/hr</p>
                  <button className="btn-primary" type="submit" disabled={busy}>Launch VM</button>
                </div>
              </form>
              {formError && <p className="mt-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]" role="alert">{formError}</p>}

              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Name</th>
                      {isAdmin && <th className="py-2 pr-3">Tenant</th>}
                      <th className="py-2 pr-3">Image</th>
                      <th className="py-2 pr-3">Host</th>
                      <th className="py-2 pr-3">Size</th>
                      <th className="py-2 pr-3">State</th>
                      <th className="py-2 pr-3">Accrued Cost</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vms.length === 0 && (
                      <tr><td className="py-6 text-slate-500" colSpan={isAdmin ? 8 : 7}>No virtual machines.</td></tr>
                    )}
                    {vms.map((vm) => {
                      const bill = billsById[vm.id];
                      const target = migrateTarget[vm.id] || hostPayload.hosts.find((host) => host.id !== vm.hostId)?.id || "";
                      return (
                        <tr key={vm.id} className="border-t border-[#E2E8F0] align-top">
                          <td className="py-3 pr-3 font-medium">{vm.name}</td>
                          {isAdmin && <td className="py-3 pr-3">{vm.tenantName}</td>}
                          <td className="py-3 pr-3 text-slate-600">{vm.osImage}</td>
                          <td className="metric py-3 pr-3 text-xs">{vm.hostName || "—"}</td>
                          <td className="metric py-3 pr-3 text-xs">{vm.vcpu} vCPU<br />{vm.ramGb} GB</td>
                          <td className="py-3 pr-3"><StatusBadge state={vm.state} /></td>
                          <td className="metric py-3 pr-3 text-xs">{rupee(bill?.totalCostPrecise || bill?.totalCost || 0)}</td>
                          <td className="py-3">
                            {vm.state !== "Terminated" && (
                              <div className="flex flex-col gap-2">
                                <div className="flex flex-wrap gap-2">
                                  {vm.state === "Running" && (
                                    <button type="button" className="btn-quiet h-8 px-2 text-xs" disabled={busy} onClick={() => run(() => api.setVmState(vm.id, "Stopped")).catch(() => {})}>Stop</button>
                                  )}
                                  {vm.state === "Stopped" && (
                                    <button type="button" className="btn-primary h-8 px-2 text-xs" disabled={busy} onClick={() => run(() => api.setVmState(vm.id, "Running")).catch(() => {})}>Start</button>
                                  )}
                                  <button type="button" className="btn-danger h-8 px-2 text-xs" disabled={busy} onClick={() => { if (window.confirm(`Terminate ${vm.name}?`)) run(() => api.setVmState(vm.id, "Terminated")).catch(() => {}); }}>Terminate</button>
                                </div>
                                {isAdmin && vm.state === "Running" && (
                                  <div className="flex gap-2">
                                    <label className="sr-only" htmlFor={`migrate-${vm.id}`}>Target host</label>
                                    <select id={`migrate-${vm.id}`} className="field h-8 w-36 py-1 text-xs" value={target} onChange={(event) => setMigrateTarget((prev) => ({ ...prev, [vm.id]: event.target.value }))}>
                                      {hostPayload.hosts.map((host) => (
                                        <option key={host.id} value={host.id}>{host.name}{host.id === vm.hostId ? " (current)" : ""}</option>
                                      ))}
                                    </select>
                                    <button type="button" className="btn-quiet h-8 px-2 text-xs" disabled={busy || !target} onClick={() => run(() => api.migrateVm(vm.id, target)).catch(() => {})}>Migrate</button>
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>}
          </div>
        )}

        {tab === "optimizer" && (
          <div className="space-y-6">
            <section className="surface overflow-hidden p-5 md:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0D9488]">Cluster control center</p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight">Consolidation &amp; SLA</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Balance utilization, reduce idle power, and protect workload performance with live cluster policies.</p>
                </div>
                {!isAdmin && <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">Admin-only execution · Read-only metrics</span>}
              </div>
              {banner && (
                <p className={`mt-4 rounded-lg border px-3 py-2 text-sm ${banner.tone === "err" ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]" : "border-teal-100 bg-teal-50 text-teal-900"}`} role="status">
                  {banner.text}
                </p>
              )}
              <div className="mt-6 grid gap-4 lg:grid-cols-3">
                <article tabIndex={0} className="rounded-2xl border border-slate-200 bg-white p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Server consolidation</p>
                      <h3 className="mt-2 text-lg font-semibold">Reduce idle footprint</h3>
                    </div>
                    <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">200 W / host</span>
                  </div>
                  <p className="mt-3 min-h-12 text-sm leading-5 text-slate-600">Pack running VMs efficiently and power off hosts no longer needed.</p>
                  <div className="mt-4 rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Last consolidation</p>
                    <p className="metric mt-1 text-sm font-semibold">
                      {consolidationResult
                        ? `${consolidationResult.hostsPoweredOff || 0} hosts off · ${consolidationResult.wattsSaved || 0} W saved`
                        : `${hostPayload.hosts.filter((host) => host.status === "Powered Off").length} hosts off · ${hostPayload.hosts.filter((host) => host.status === "Powered Off").length * (meta.idleWattsPerHost || 200)} W saved`}
                    </p>
                  </div>
                  {isAdmin && <button type="button" className="btn-primary mt-4 w-full" disabled={busy} onClick={async () => {
                    try {
                      const result = await run(() => api.consolidate());
                      setConsolidationResult(result);
                    } catch {}
                  }}>Run consolidation</button>}
                </article>

                <article tabIndex={0} className="rounded-2xl border border-slate-200 bg-white p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Noisy-neighbor SLA</p>
                  <h3 className="mt-2 text-lg font-semibold">Automatic rebalancer</h3>
                  <p className="mt-3 min-h-12 text-sm leading-5 text-slate-600">Flag hosts above 85% load and live-migrate a heavy VM when placement allows.</p>
                  <div className="mt-4 rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Hosts currently above SLA line</p>
                    <p className="metric mt-1 text-sm font-semibold">{hostPayload.hosts.filter((host) => host.status !== "Powered Off" && Math.max(host.totalVcpu ? host.usedVcpu / host.totalVcpu : 0, host.totalRamGb ? host.usedRamGb / host.totalRamGb : 0) > 0.85).length}</p>
                  </div>
                  {isAdmin && <button type="button" className="btn-primary mt-4 w-full" disabled={busy} onClick={() => run(() => api.rebalance()).catch(() => {})}>Rebalance cluster</button>}
                </article>

                <article tabIndex={0} className="rounded-2xl border border-slate-200 bg-white p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Placement policy</p>
                  <h3 className="mt-2 text-lg font-semibold">Choose the scheduler</h3>
                  <p className="mt-3 min-h-12 text-sm leading-5 text-slate-600">Switch between predictable Best-Fit packing and First-Fit placement.</p>
                  <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 p-3">
                    <span className="text-xs text-slate-500">Active policy</span>
                    <span className="rounded-full bg-white px-3 py-1 text-sm font-semibold text-slate-800 shadow-sm">{hostPayload.placementPolicy || "Best-Fit"}</span>
                  </div>
                  {isAdmin && <button type="button" className="btn-quiet mt-4 w-full" disabled={busy} onClick={() => run(() => api.setPolicy(hostPayload.placementPolicy === "First-Fit" ? "Best-Fit" : "First-Fit"))}>
                    Switch to {hostPayload.placementPolicy === "First-Fit" ? "Best-Fit" : "First-Fit"}
                  </button>}
                </article>
              </div>
            </section>
          </div>
        )}

        {tab === "billing" && (
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <section className="surface p-4 md:p-5">
              <h2 className="text-lg font-semibold">Accrued Cost</h2>
              <p className="metric mt-1 text-xs text-slate-500">
                vCPU-h × ₹{Number(billing?.rates?.vcpuPerHour || meta.vcpuRatePerHour).toFixed(2)} + GB-h × ₹{Number(billing?.rates?.ramPerGbHour || meta.ramRatePerGbHour).toFixed(2)}
              </p>
              {billing?.summary && (
                <div className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="text-xs text-slate-500">Total</p>
                  <p className="metric text-2xl font-medium">₹{billing.summary.totalCostPrecise}</p>
                  <p className="metric text-xs text-slate-500">₹{billing.summary.totalCostSummary} · {duration(billing.summary.runningSeconds)}</p>
                </div>
              )}
              <div className="mt-4 space-y-4">
                {(billing?.tenants || []).map((tenant) => (
                  <div key={tenant.tenantId}>
                    <div className="flex items-baseline justify-between">
                      <h3 className="font-medium">{tenant.tenantName}</h3>
                      <p className="metric text-sm">₹{tenant.totalCostPrecise}</p>
                    </div>
                    <ul className="mt-2 space-y-2">
                      {(billing?.vms || []).filter((vm) => vm.tenantId === tenant.tenantId).map((vm) => (
                        <li key={vm.vmId} className="rounded-md border border-[#E2E8F0] px-3 py-2 text-xs">
                          <span className="font-medium">{vm.name}</span>
                          <span className="metric mt-1 block text-slate-600">
                            {Number(vm.vcpuHours).toFixed(4)} vCPU-h × ₹{Number(billing.rates.vcpuPerHour).toFixed(2)} + {Number(vm.ramGbHours).toFixed(4)} GB-h × ₹{Number(billing.rates.ramPerGbHour).toFixed(2)} = ₹{vm.totalCostPrecise}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {!billing?.tenants?.length && <p className="text-sm text-slate-500">No billable VMs.</p>}
              </div>
            </section>
            <section className="surface p-4 md:p-5">
              <h2 className="text-lg font-semibold">Audit Trail</h2>
              <div ref={logRef} className="mt-3 max-h-[32rem] overflow-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="sticky top-0 bg-white text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2 pr-3">VM</th>
                      <th className="py-2 pr-3">Tenant</th>
                      <th className="py-2">Host</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...events].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp)).map((event) => (
                      <tr key={event.id} className="border-t border-[#E2E8F0]">
                        <td className="metric py-2 pr-3 text-slate-500">{new Date(event.timestamp).toLocaleString()}</td>
                        <td className="py-2 pr-3">{event.type}</td>
                        <td className="py-2 pr-3">{event.vmName}</td>
                        <td className="py-2 pr-3">{event.tenantName}</td>
                        <td className="metric py-2">{eventWhere(event)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {events.length === 0 && <p className="py-4 text-sm text-slate-500">No events.</p>}
              </div>
            </section>
          </div>
        )}

        {tab === "telemetry" && (
          <div className="space-y-6">
            <section className="surface p-4 md:p-5">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-lg font-semibold">Host utilization</h2>
                <p className="metric text-[11px] text-slate-500">
                  {telemetry?.latest?.takenAt ? new Date(telemetry.latest.takenAt).toLocaleTimeString() : "Waiting"}
                </p>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {heatCells.map((cell) => {
                  const peak = Math.max(cell.cpuPercent || 0, cell.ramPercent || 0);
                  const off = cell.status === "Powered Off";
                  return (
                    <div key={cell.name} tabIndex={0} className={`rounded-lg border p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${heatTone(peak, off)}`}>
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="metric">{cell.name}</span>
                        <span>{off ? "Off" : cell.slaRisk ? "SLA" : "OK"}</span>
                      </div>
                      <p className="metric mt-2 text-3xl font-medium">{off ? "—" : `${peak.toFixed(0)}%`}</p>
                      <p className="metric mt-1 text-xs">CPU {Number(cell.cpuPercent || 0).toFixed(1)}% · RAM {Number(cell.ramPercent || 0).toFixed(1)}%</p>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="surface p-4 md:p-5">
              <h2 className="text-lg font-semibold">System parameters</h2>
              <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Param label="Cores / host" value={meta.physicalCoresPerHost} />
                <Param label="vCPU / host" value={meta.vcpuPerHost} />
                <Param label="Memory / host" value={`${meta.ramGbPerHost} GB`} />
                <Param label="Overcommit" value={`${meta.overcommitRatio}×`} />
                <Param label="vCPU rate" value={`₹${Number(meta.vcpuRatePerHour).toFixed(2)}/h`} />
                <Param label="Memory rate" value={`₹${Number(meta.ramRatePerGbHour).toFixed(2)}/GB-h`} />
                <Param label="Idle power" value={`${meta.idleWattsPerHost ?? 200} W`} />
                <Param label="SLA line" value={`${Math.round((meta.slaRiskThreshold || 0.85) * 100)}%`} />
                <Param label="Policies" value={(meta.policies || []).join(" · ")} />
              </dl>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function HealthPill({ health, online }) {
  return (
    <span className={`metric rounded-full border px-2.5 py-1 text-[11px] ${online ? "border-[#CCFBF1] bg-[#F0FDFA] text-[#0F766E]" : "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"}`}>
      {online ? `${health.roll_no} · ${health.commit}` : "API offline"}
    </span>
  );
}

function Capability({ title, text }) {
  return (
    <article tabIndex={0} className="surface rounded-2xl bg-white/75 p-5 shadow-sm backdrop-blur-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 text-sm leading-5 text-slate-600">{text}</p>
    </article>
  );
}

function Rate({ label, value, unit }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className="text-right">
        <strong className="metric text-lg font-semibold">{value}</strong>
        <span className="text-xs text-slate-500">{unit}</span>
      </span>
    </div>
  );
}

function TierCard({ name, vcpu, ram, price, featured = false, onLaunch }) {
  return (
    <article tabIndex={0} className={`flex h-full flex-col rounded-2xl border p-5 shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 ${featured ? "border-teal-300 bg-teal-50/60" : "border-slate-200 bg-white/80"}`}>
      {featured && <span className="mb-3 w-fit rounded-full bg-teal-100 px-2.5 py-1 text-[11px] font-semibold text-teal-800">Most popular</span>}
      <h3 className="text-base font-semibold">{name}</h3>
      <p className="mt-3 text-sm text-slate-600">{vcpu}</p>
      <p className="text-sm text-slate-600">{ram}</p>
      <p className="metric mt-5 text-xl font-semibold">{price}</p>
      <a href="#signin" onClick={onLaunch} className="btn-quiet mt-auto block w-full pt-2.5 text-center">Launch Tier</a>
    </article>
  );
}

function Meter({ label, used, total, unit, ratio }) {
  const width = Math.max(0, Math.min(100, ratio));
  return (
    <div className="mt-3">
      <div className="mb-1 flex justify-between text-xs text-slate-500">
        <span>{label}</span>
        <span className="metric text-[#0F172A]">{used}/{total} {unit}</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#F1F5F9]">
        <div className={`h-full rounded-full ${ratio >= 85 ? "bg-[#B91C1C]" : "bg-[#0D9488]"}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function StatusBadge({ state }) {
  const styles = {
    Running: "bg-[#F0FDFA] text-[#0F766E]",
    Stopped: "bg-[#FFFBEB] text-[#B45309]",
    Terminated: "bg-[#F1F5F9] text-slate-500",
  };
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${styles[state] || styles.Terminated}`}>{state}</span>;
}

function heatTone(percent, poweredOff) {
  if (poweredOff) return "border-[#E2E8F0] bg-[#F8FAFC] text-slate-400";
  if (percent >= 85) return "border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]";
  if (percent >= 60) return "border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]";
  return "border-[#E2E8F0] bg-white text-[#0F172A]";
}

function Param({ label, value }) {
  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="metric mt-1 text-sm">{value}</dd>
    </div>
  );
}
