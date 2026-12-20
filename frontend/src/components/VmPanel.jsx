import { useMemo, useState } from "react";

function money(precise) {
  return `₹${Number(precise || 0).toFixed(4)}`;
}

function StatusBadge({ state }) {
  const styles = {
    Running: "bg-emerald-400/15 text-emerald-200",
    Stopped: "bg-amber-400/15 text-amber-100",
    Terminated: "bg-slate-700 text-slate-300",
  };
  return <span className={`rounded-full px-2 py-1 text-[11px] ${styles[state] || styles.Terminated}`}>{state}</span>;
}

export default function VmPanel({
  user,
  vms,
  hosts,
  tenants,
  billsById,
  meta,
  busy,
  onCreate,
  onState,
  onMigrate,
}) {
  const [name, setName] = useState("");
  const [vcpu, setVcpu] = useState(2);
  const [ramGb, setRamGb] = useState(4);
  const [osImage, setOsImage] = useState(meta.osImages[0]);
  const [tenantId, setTenantId] = useState(user.id);
  const [error, setError] = useState("");
  const [targets, setTargets] = useState({});

  const hourly = useMemo(
    () => vcpu * meta.vcpuRatePerHour + ramGb * meta.ramRatePerGbHour,
    [vcpu, ramGb, meta]
  );

  async function launch(event) {
    event.preventDefault();
    setError("");
    try {
      await onCreate({
        name,
        vcpu: Number(vcpu),
        ramGb: Number(ramGb),
        osImage,
        ...(user.role === "admin" ? { tenantId } : {}),
      });
      setName("");
    } catch (err) {
      setError(err.message);
    }
  }

  async function act(fn) {
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="card p-4 md:p-5">
      <h2 className="text-lg font-semibold">Virtual machines</h2>
      <p className="mb-4 text-sm text-slate-400">Launch places the VM on a host and starts it. A red banner is the scheduler’s exact rejection.</p>

      <form onSubmit={launch} className="grid gap-3 md:grid-cols-2">
        <label className="text-sm text-slate-300 md:col-span-2">
          VM name
          <input className="field mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="lab-web-02" required />
        </label>
        {user.role === "admin" && (
          <label className="text-sm text-slate-300 md:col-span-2">
            Tenant
            <select className="field mt-1" value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.tenantName} ({tenant.email})
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm text-slate-300">
          vCPU · {vcpu}
          <input className="mt-2 w-full accent-cyan-300" type="range" min="1" max={meta.vcpuPerHost} value={vcpu} onChange={(event) => setVcpu(Number(event.target.value))} />
          <input className="field mt-2" type="number" min="1" max={meta.vcpuPerHost} value={vcpu} onChange={(event) => setVcpu(Number(event.target.value))} />
        </label>
        <label className="text-sm text-slate-300">
          RAM GB · {ramGb}
          <input className="mt-2 w-full accent-cyan-300" type="range" min="1" max={meta.ramGbPerHost} value={ramGb} onChange={(event) => setRamGb(Number(event.target.value))} />
          <input className="field mt-2" type="number" min="1" max={meta.ramGbPerHost} value={ramGb} onChange={(event) => setRamGb(Number(event.target.value))} />
        </label>
        <label className="text-sm text-slate-300 md:col-span-2">
          OS image
          <select className="field mt-1" value={osImage} onChange={(event) => setOsImage(event.target.value)}>
            {meta.osImages.map((image) => (
              <option key={image}>{image}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <p className="font-mono text-sm text-cyan-200">Estimated ₹{hourly.toFixed(2)}/hr</p>
          <button className="btn-primary" type="submit" disabled={busy}>
            Launch VM
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-3 rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-100" role="alert">
          {error}
        </p>
      )}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-2 pr-3">Name</th>
              {user.role === "admin" && <th className="py-2 pr-3">Tenant</th>}
              <th className="py-2 pr-3">OS</th>
              <th className="py-2 pr-3">Host</th>
              <th className="py-2 pr-3">Size</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Accrued</th>
              <th className="py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {vms.length === 0 && (
              <tr>
                <td className="py-6 text-slate-500" colSpan={user.role === "admin" ? 8 : 7}>
                  No virtual machines for this login.
                </td>
              </tr>
            )}
            {vms.map((vm) => {
              const bill = billsById[vm.id];
              const target = targets[vm.id] || hosts.find((host) => host.id !== vm.hostId)?.id || "";
              return (
                <tr key={vm.id} className="border-t border-line align-top">
                  <td className="py-3 pr-3 font-medium">{vm.name}</td>
                  {user.role === "admin" && <td className="py-3 pr-3 text-slate-300">{vm.tenantName}</td>}
                  <td className="py-3 pr-3 text-slate-300">{vm.osImage}</td>
                  <td className="py-3 pr-3 font-mono text-xs">{vm.hostName || "—"}</td>
                  <td className="py-3 pr-3 font-mono text-xs">
                    {vm.vcpu} vCPU
                    <br />
                    {vm.ramGb} GB
                  </td>
                  <td className="py-3 pr-3">
                    <StatusBadge state={vm.state} />
                  </td>
                  <td className="py-3 pr-3 font-mono text-xs text-cyan-200">{money(bill?.totalCostPrecise || bill?.totalCost || 0)}</td>
                  <td className="py-3">
                    {vm.state !== "Terminated" && (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          {vm.state === "Running" && (
                            <button type="button" className="btn-warn" disabled={busy} onClick={() => act(() => onState(vm.id, "Stopped"))}>
                              Stop
                            </button>
                          )}
                          {vm.state === "Stopped" && (
                            <button type="button" className="btn-primary" disabled={busy} onClick={() => act(() => onState(vm.id, "Running"))}>
                              Start
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-danger"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Terminate ${vm.name}? This cannot be undone.`)) {
                                act(() => onState(vm.id, "Terminated"));
                              }
                            }}
                          >
                            Terminate
                          </button>
                        </div>
                        {user.role === "admin" && vm.state === "Running" && (
                          <div className="flex gap-2">
                            <select
                              className="field py-1"
                              value={target}
                              onChange={(event) => setTargets((prev) => ({ ...prev, [vm.id]: event.target.value }))}
                            >
                              {hosts.map((host) => (
                                <option key={host.id} value={host.id}>
                                  {host.name}
                                  {host.id === vm.hostId ? " (current)" : ""}
                                </option>
                              ))}
                            </select>
                            <button type="button" className="btn-ghost" disabled={busy || !target} onClick={() => act(() => onMigrate(vm.id, target))}>
                              Migrate
                            </button>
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
    </section>
  );
}
