import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { Spinner, ErrorText } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const FEATURES = [
  { icon: "shield", title: "Secret & credential detection", desc: "29 patterns across secrets, PII, endpoints and keys." },
  { icon: "schedule", title: "Automated scheduling", desc: "Hourly to custom cron — timezone-aware and hands-off." },
  { icon: "reports", title: "RBAC, audit & reporting", desc: "Granular roles, activity logs and exportable reports." },
];

export default function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("admin@example.com");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);
  const [hint, setHint] = useState(false);

  if (user) navigate("/", { replace: true });

  const submit = async (e) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      await login(email, password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full grid lg:grid-cols-[1.05fr_1fr] bg-bg">
      {/* ---------- Brand panel ---------- */}
      <div className="relative hidden lg:flex flex-col justify-between p-12 xl:p-16 overflow-hidden text-white"
        style={{ backgroundColor: "#0b1020", backgroundImage: "radial-gradient(120% 120% at 0% 0%, rgb(var(--c-accent)/0.55), transparent 45%), radial-gradient(120% 120% at 100% 100%, rgb(var(--c-accent2)/0.45), transparent 50%)" }}>
        <div className="absolute -top-32 -left-20 w-[26rem] h-[26rem] rounded-full bg-white/10 blur-3xl" />
        <div className="absolute inset-0 opacity-[0.06]"
          style={{ backgroundImage: "radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)", backgroundSize: "24px 24px" }} />

        {/* logo */}
        <div className="relative flex items-center gap-2.5">
          <div className="w-9 h-9 grid place-items-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
            <Icon name="scan" className="w-5 h-5" />
          </div>
          <span className="font-semibold text-lg tracking-tight">RepoGuard</span>
        </div>

        {/* headline + features */}
        <div className="relative max-w-lg">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider px-3 py-1 rounded-full bg-white/10 ring-1 ring-white/15 text-white/80 mb-7">
            <Icon name="shield" className="w-3.5 h-3.5" /> Enterprise repository security
          </span>
          <h2 className="text-[2.6rem] leading-[1.08] font-bold tracking-tight">Scan every repo.<br /><span className="text-white/70">Catch every secret.</span></h2>
          <p className="text-white/60 mt-5 text-[15px] leading-relaxed max-w-md">
            Continuous scanning, automated scheduling, role-based access and reporting — unified in one console.
          </p>

          <ul className="mt-9 space-y-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex items-start gap-3.5">
                <div className="w-9 h-9 shrink-0 grid place-items-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Icon name={f.icon} className="w-[18px] h-[18px] text-white/90" />
                </div>
                <div>
                  <p className="font-medium text-[15px] leading-tight">{f.title}</p>
                  <p className="text-white/55 text-[13px] mt-1">{f.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* footer */}
        <div className="relative flex items-center justify-between text-white/45 text-xs border-t border-white/10 pt-6">
          <span>© 2026 RepoGuard · All rights reserved</span>
          <div className="flex gap-6">
            <span><b className="text-white/80">29</b> patterns</span>
            <span><b className="text-white/80">6</b> providers</span>
            <span><b className="text-white/80">∞</b> schedules</span>
          </div>
        </div>
      </div>

      {/* ---------- Sign-in panel ---------- */}
      <div className="relative grid place-items-center p-6"
        style={{ backgroundImage: "radial-gradient(80% 60% at 50% 0%, rgb(var(--c-accent)/0.06), transparent 70%)" }}>
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-2.5 mb-8 justify-center">
            <div className="w-9 h-9 grid place-items-center rounded-xl text-white font-bold"
              style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
              <Icon name="scan" className="w-5 h-5" />
            </div>
            <span className="text-lg font-bold text-ink">RepoGuard</span>
          </div>

          <form onSubmit={submit} className="card p-8">
            <h1 className="text-[26px] font-bold text-ink tracking-tight">Welcome back</h1>
            <p className="text-sm text-dim mt-1.5 mb-7">Sign in to your administration console.</p>

            <label className="label">Email address</label>
            <div className="relative mb-4">
              <Icon name="users" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input !pl-9" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoComplete="username" />
            </div>

            <div className="flex items-center justify-between mb-1.5">
              <label className="label !mb-0">Password</label>
              <button type="button" onClick={() => setHint((h) => !h)} className="text-xs font-medium text-brand hover:underline">Forgot password?</button>
            </div>
            <div className="relative">
              <Icon name="lock" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input !pl-9 !pr-10" type={show ? "text" : "password"} value={password}
                onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required autoComplete="current-password" />
              <button type="button" onClick={() => setShow((s) => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink" tabIndex={-1} title={show ? "Hide" : "Show"}>
                <Icon name="eye" className="w-4 h-4" />
              </button>
            </div>
            {hint && <p className="text-xs text-muted mt-2">Contact your administrator to reset your password.</p>}

            <ErrorText>{error}</ErrorText>

            <button className="btn-primary w-full mt-7 !py-2.5" disabled={loading}>
              {loading ? <Spinner /> : <>Sign in <Icon name="chevronRight" className="w-4 h-4" /></>}
            </button>

            <div className="flex items-center gap-2 mt-6 text-[11px] text-muted">
              <Icon name="lock" className="w-3.5 h-3.5" />
              <span>Protected by JWT authentication & encrypted credential storage.</span>
            </div>
          </form>

          <p className="text-xs text-muted mt-5 text-center">
            Default super admin is seeded from the server <code className="text-dim">.env</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
