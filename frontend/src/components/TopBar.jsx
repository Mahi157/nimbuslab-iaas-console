export default function TopBar({ user, health, onLogout }) {
  const online = health && !health.error;
  const label = online ? `${health.roll_no} · ${health.commit}` : "API offline";

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ink/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 md:px-6">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-300 text-sm font-semibold text-ink">N</span>
          <div>
            <p className="text-sm font-semibold leading-none">NimbusLab</p>
            <p className="mt-1 text-[11px] text-slate-500">Mini IaaS</p>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-line bg-white/5 px-3 py-1 text-xs">
            <span className="text-slate-300">{user.tenantName}</span>
            <span className={`ml-2 uppercase tracking-wide ${user.role === "admin" ? "text-cyan-300" : "text-amber-300"}`}>
              {user.role}
            </span>
          </span>
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] ${
              online ? "border-emerald-400/30 text-emerald-200" : "border-rose-400/40 text-rose-200"
            }`}
            title="GET /health"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-300" : "bg-rose-300"}`} />
            {label}
          </span>
          <button type="button" className="btn-ghost" onClick={onLogout}>
            Logout
          </button>
        </div>
      </div>
    </header>
  );
}
