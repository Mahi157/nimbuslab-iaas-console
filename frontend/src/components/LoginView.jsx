import { useState } from "react";

const DEMOS = [
  {
    label: "Login as Admin",
    email: "admin@abes.ac.in",
    password: "admin123",
    detail: "ABES Cloud Ops · admin",
  },
  {
    label: "Login as CSE Lab 1",
    email: "cse_lab1@abes.ac.in",
    password: "tenant123",
    detail: "CSE Lab 1 · tenant",
  },
  {
    label: "Login as Project Alpha",
    email: "project_alpha@abes.ac.in",
    password: "tenant123",
    detail: "Project Alpha · tenant",
  },
];

export default function LoginView({ onLogin, busy, error }) {
  const [email, setEmail] = useState("admin@abes.ac.in");
  const [password, setPassword] = useState("admin123");

  function submit(event) {
    event.preventDefault();
    onLogin(email, password);
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(34,211,238,0.16),_transparent_42%)]" />
      <div className="card relative w-full max-w-md p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-300 text-lg font-semibold text-ink">N</span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">NimbusLab</h1>
            <p className="text-sm text-slate-400">Mini IaaS console</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm text-slate-300">
            Email
            <input className="field mt-1" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label className="block text-sm text-slate-300">
            Password
            <input className="field mt-1" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          </label>
          {error && (
            <p className="rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-100" role="alert">
              {error}
            </p>
          )}
          <button className="btn-primary w-full" type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="mt-6 space-y-2">
          <p className="text-xs uppercase tracking-wider text-slate-500">1-click demo login</p>
          {DEMOS.map((demo) => (
            <button
              key={demo.email}
              type="button"
              className="btn-ghost w-full justify-between"
              disabled={busy}
              onClick={() => onLogin(demo.email, demo.password)}
            >
              <span>{demo.label}</span>
              <span className="font-mono text-[11px] text-slate-400">{demo.detail}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
