import { useEffect, useRef } from "react";

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function detail(event) {
  if (event.fromHostName && event.toHostName) return `${event.fromHostName} → ${event.toHostName}`;
  return event.hostName || "—";
}

export default function BillingPanel({ billing, events }) {
  const logRef = useRef(null);
  const rates = billing?.rates || { vcpuPerHour: 3, ramPerGbHour: 0.5 };
  const summary = billing?.summary;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [events]);

  return (
    <section className="space-y-4">
      <div className="card p-4 md:p-5">
        <h2 className="text-lg font-semibold">Event-log billing</h2>
        <p className="mt-1 text-sm text-slate-400">
          Runtime is the gap from each START to the matching STOP or TERMINATE. A VM that is still running is measured through the current poll.
          Price is vCPU-hours × ₹{Number(rates.vcpuPerHour).toFixed(2)} + RAM GB-hours × ₹{Number(rates.ramPerGbHour).toFixed(2)}.
        </p>
        {summary && (
          <div className="mt-4 rounded-xl border border-cyan-300/20 bg-cyan-300/5 p-3">
            <p className="text-xs uppercase tracking-wider text-slate-400">Live total</p>
            <p className="font-mono text-2xl text-cyan-200">₹{summary.totalCostPrecise}</p>
            <p className="text-xs text-slate-400">
              Invoice summary ₹{summary.totalCostSummary} · {formatDuration(summary.runningSeconds)} billable
            </p>
          </div>
        )}
        <div className="mt-4 space-y-4">
          {(billing?.tenants || []).map((tenant) => (
            <div key={tenant.tenantId}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-medium">{tenant.tenantName}</h3>
                <p className="font-mono text-sm text-cyan-200">₹{tenant.totalCostPrecise}</p>
              </div>
              <ul className="mt-2 space-y-2">
                {(billing?.vms || [])
                  .filter((vm) => vm.tenantId === tenant.tenantId)
                  .map((vm) => (
                    <li key={vm.vmId} className="rounded-lg border border-line px-3 py-2 text-xs text-slate-300">
                      <span className="font-medium text-slate-100">{vm.name}</span>
                      <span className="mt-1 block font-mono">
                        {Number(vm.vcpuHours).toFixed(4)} vCPU-h × ₹{Number(rates.vcpuPerHour).toFixed(2)} + {Number(vm.ramGbHours).toFixed(4)} GB-h × ₹
                        {Number(rates.ramPerGbHour).toFixed(2)} = ₹{vm.totalCostPrecise}
                      </span>
                      <span className="mt-1 block text-slate-500">{formatDuration(vm.runningSeconds)} · {vm.state}</span>
                    </li>
                  ))}
              </ul>
              <p className="mt-2 text-xs text-slate-500">Tenant invoice ₹{tenant.totalCostSummary}</p>
            </div>
          ))}
          {!billing?.tenants?.length && <p className="text-sm text-slate-500">No billable VMs yet.</p>}
        </div>
      </div>

      <div className="card p-4 md:p-5">
        <h2 className="text-lg font-semibold">Chronological event log</h2>
        <p className="mb-3 text-sm text-slate-400">Oldest at the top. New rows appear at the bottom as you launch, stop, migrate, or consolidate.</p>
        <div ref={logRef} className="max-h-80 overflow-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 bg-panel text-slate-500">
              <tr>
                <th className="py-2 pr-3">Timestamp</th>
                <th className="py-2 pr-3">Event</th>
                <th className="py-2 pr-3">VM</th>
                <th className="py-2 pr-3">Tenant</th>
                <th className="py-2">Host / migration</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-t border-line">
                  <td className="py-2 pr-3 font-mono text-slate-400">{new Date(event.timestamp).toLocaleString()}</td>
                  <td className="py-2 pr-3 font-medium">{event.type}</td>
                  <td className="py-2 pr-3">{event.vmName}</td>
                  <td className="py-2 pr-3 text-slate-300">{event.tenantName}</td>
                  <td className="py-2 font-mono text-slate-300">{detail(event)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {events.length === 0 && <p className="py-4 text-sm text-slate-500">No events yet.</p>}
        </div>
      </div>
    </section>
  );
}
