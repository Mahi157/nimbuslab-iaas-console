function tone(percent, poweredOff) {
  if (poweredOff) return "bg-slate-800/80 text-slate-400 border-slate-700";
  if (percent >= 85) return "bg-rose-500/80 text-white border-rose-300/40";
  if (percent >= 60) return "bg-amber-400/80 text-ink border-amber-200/40";
  if (percent >= 30) return "bg-cyan-400/70 text-ink border-cyan-200/40";
  return "bg-emerald-400/70 text-ink border-emerald-200/40";
}

export default function Heatmap({ cells, takenAt }) {
  return (
    <section className="card p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Utilization heatmap</h2>
          <p className="text-sm text-slate-400">CPU and RAM load across the pool. Rose means the 85% SLA line is crossed.</p>
        </div>
        <p className="font-mono text-[11px] text-slate-500">
          {takenAt ? `Snapshot ${new Date(takenAt).toLocaleTimeString()}` : "Waiting for telemetry"}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cells.map((cell) => {
          const peak = Math.max(cell.cpuPercent || 0, cell.ramPercent || 0);
          const off = cell.status === "Powered Off";
          return (
            <div key={cell.name} className={`rounded-xl border p-4 ${tone(peak, off)}`}>
              <div className="flex items-center justify-between text-xs uppercase tracking-wider">
                <span>{cell.name}</span>
                <span>{off ? "Off" : cell.slaRisk ? "SLA" : "OK"}</span>
              </div>
              <p className="mt-2 font-mono text-3xl font-medium">{off ? "—" : `${peak.toFixed(0)}%`}</p>
              <p className="mt-1 font-mono text-xs">
                CPU {Number(cell.cpuPercent || 0).toFixed(1)}% · RAM {Number(cell.ramPercent || 0).toFixed(1)}%
              </p>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-3 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-emerald-400" /> 0–30%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-cyan-400" /> 30–60%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-amber-400" /> 60–85%</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-rose-500" /> 85%+ SLA risk</span>
        <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-slate-700" /> Powered off</span>
      </div>
    </section>
  );
}
