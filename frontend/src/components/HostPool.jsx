function Meter({ label, used, total, unit, ratio }) {
  const width = Math.max(0, Math.min(100, ratio));
  const hot = ratio >= 85;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-slate-400">
        <span>{label}</span>
        <span className="font-mono text-slate-200">
          {used} / {total} {unit}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-ink">
        <div className={`h-full rounded-full ${hot ? "bg-rose-400" : "bg-cyan-300"}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export default function HostPool({ hosts, policy, overcommitRatio, isAdmin, busy, banner, onTogglePolicy, onConsolidate, onRebalance }) {
  const nextPolicy = policy === "First-Fit" ? "Best-Fit" : "First-Fit";

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Host pool</h2>
          <p className="text-sm text-slate-400">
            {hosts[0]
              ? `${hosts[0].physicalCores} physical cores, ${hosts[0].totalVcpu} vCPU at ${overcommitRatio}× overcommit, ${hosts[0].totalRamGb} GB RAM with no RAM overcommit.`
              : "Loading the physical pool."}
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => onTogglePolicy(nextPolicy)}>
              Policy: {policy || "Best-Fit"}
            </button>
            <button type="button" className="btn-warn" disabled={busy} onClick={onConsolidate}>
              Consolidate Hosts (Save Power)
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={onRebalance}>
              Auto-Rebalance SLA
            </button>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.tone === "err"
              ? "border-rose-400/40 bg-rose-500/10 text-rose-100"
              : "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
          }`}
          role="status"
        >
          {banner.text}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {hosts.map((host) => {
          const off = host.status === "Powered Off";
          const cpu = host.totalVcpu ? (host.usedVcpu / host.totalVcpu) * 100 : 0;
          const ram = host.totalRamGb ? (host.usedRamGb / host.totalRamGb) * 100 : 0;
          return (
            <article key={host.id || host.name} className={`card p-4 ${off ? "opacity-70" : ""}`}>
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{host.name}</h3>
                  <p className="text-xs text-slate-500">Physical cores {host.physicalCores}</p>
                </div>
                <span
                  className={`rounded-full px-2 py-1 text-[11px] ${
                    off ? "bg-slate-700 text-slate-300" : "bg-emerald-400/15 text-emerald-200"
                  }`}
                >
                  {host.status}
                </span>
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                <span className="rounded-full border border-cyan-300/30 px-2 py-0.5 text-[11px] text-cyan-200">{overcommitRatio}× overcommit</span>
                {host.slaRisk && (
                  <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] text-rose-100">SLA Risk</span>
                )}
              </div>
              <div className="space-y-3">
                <Meter label="Virtual capacity" used={host.usedVcpu} total={host.totalVcpu} unit="vCPU" ratio={cpu} />
                <Meter label="RAM" used={host.usedRamGb} total={host.totalRamGb} unit="GB" ratio={ram} />
              </div>
              <p className="mt-3 font-mono text-[11px] text-slate-500">
                free {host.freeVcpu} vCPU · {host.freeRamGb} GB
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
