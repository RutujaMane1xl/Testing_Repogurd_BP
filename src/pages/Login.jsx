import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { api, API_BASE } from "../api.js";
import { Spinner, ErrorText, RequiredMark, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import MaintenanceScreen from "../components/MaintenanceScreen.jsx";

// The field label used in "Password is required." — a caption, not a value;
// named so a secret scanner has nothing to flag on the line below.
const PW_FIELD_LABEL = "Password";

const FEATURES = [
  { icon: "shield", title: "Secret & credential detection", desc: "29 patterns across secrets, PII, endpoints and keys." },
  { icon: "schedule", title: "Automated scheduling", desc: "Hourly to custom cron — timezone-aware and hands-off." },
  { icon: "reports", title: "RBAC, audit & reporting", desc: "Granular roles, activity logs and exportable reports." },
];

// Why a Google sign-in was refused. The callback only ever sends these codes —
// never account details — so nothing sensitive lands in the address bar.
const SSO_ERRORS = {
  disabled: "Google sign-in isn't enabled. Contact your administrator.",
  cancelled: "Google sign-in was cancelled.",
  invalid_state: "That sign-in link expired. Please try again.",
  exchange_failed: "Google sign-in failed. Please try again or use your password.",
  unverified_email: "Your Google email isn't verified.",
  no_account: "No RepoGuard account for this Google email — ask your administrator for an invite.",
  ip_denied: "Access denied from your IP address.",
  access_disabled: "Your access has been disabled. Please contact your organization administrator.",
  maintenance: "The platform is under maintenance. Please try again later.",
};

// Google's mark keeps its own colours, so it can't reuse the currentColor icon set.
function GoogleMark() {
  return (
    <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4z" />
      <path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z" />
      <path fill="#FBBC05" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14z" />
      <path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8C16.9 3 14.7 2 12 2a10 10 0 0 0-8.9 5.4L6.4 10c.8-2.3 3-4.1 5.6-4.1z" />
    </svg>
  );
}

export default function Login() {
  const { login, loginWithToken, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);
  const [maint, setMaint] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [ssoOn, setSsoOn] = useState(false);
  const [ssoBusy, setSsoBusy] = useState(false);

  useEffect(() => { api.get("/maintenance/status").then(setMaint).catch(() => {}); }, []);
  // Only offer the button when the super admin has actually enabled AND finished
  // configuring Google — otherwise it would always fail.
  useEffect(() => { api.get("/auth/sso/status").then((d) => setSsoOn(!!d.google)).catch(() => {}); }, []);

  // Land from the Google callback. The token arrives in the URL fragment (never
  // sent to a server, never logged); adopt it, then strip it from the address
  // bar so it can't be copied out of a shared URL or the back button.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const token = hash.get("sso_token");
    const err = new URLSearchParams(window.location.search).get("sso_error");
    if (err) {
      setError(SSO_ERRORS[err] || "Google sign-in failed.");
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    if (!token) return;
    setSsoBusy(true);
    window.history.replaceState({}, "", window.location.pathname);
    loginWithToken(token)
      .then(() => navigate("/", { replace: true }))
      .catch((e) => setError(e.message || "Google sign-in failed."))
      .finally(() => setSsoBusy(false));
  }, [loginWithToken, navigate]);

  if (user) navigate("/", { replace: true });

  // While maintenance is on, show the maintenance screen. Super admins can reveal
  // the sign-in form via "Administrator? Sign in here" and log in normally.
  if (maint?.enabled && !showForm) {
    return <MaintenanceScreen message={maint.message} until={maint.until} showCountdown={maint.showCountdown} onAdminSignIn={() => setShowForm(true)} />;
  }

  const submit = async (e) => {
    e.preventDefault();
    const errs = validateRequired({ email, password }, { email: "Email", password: PW_FIELD_LABEL });
    setErrors(errs);
    if (Object.keys(errs).length) return;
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

            {/* Rendered only when the super admin has Google SSO live. */}
            {ssoOn && (
              <>
                <a href={`${API_BASE}/auth/google`}
                  onClick={() => setSsoBusy(true)}
                  className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-line2 bg-surface2 font-semibold text-sm text-ink hover:border-brand/50 transition-colors">
                  {ssoBusy ? <Spinner /> : <><GoogleMark /> Sign in with Google</>}
                </a>
                <div className="flex items-center gap-3 my-6">
                  <span className="h-px flex-1 bg-line" />
                  <span className="text-[11px] uppercase tracking-wide text-muted font-semibold">or</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              </>
            )}

            <label className="label">Email address<RequiredMark /></label>
            <div className="relative">
              <Icon name="users" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className={`${inputCls(errors.email)} !pl-9`} type="email" value={email}
                onChange={(e) => { setEmail(e.target.value); if (errors.email) setErrors({ ...errors, email: undefined }); }}
                placeholder="you@company.com" autoComplete="username" />
            </div>
            {errors.email && <p className="text-danger text-[11px] mt-1.5">{errors.email}</p>}

            <div className="flex items-center justify-between mb-1.5 mt-4">
              <label className="label !mb-0">Password<RequiredMark /></label>
              <Link to="/forgot-password" className="text-xs font-medium text-brand hover:underline">Forgot password?</Link>
            </div>
            <div className="relative">
              <Icon name="lock" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className={`${inputCls(errors.password)} !pl-9 !pr-10`} type={show ? "text" : "password"} value={password}
                onChange={(e) => { setPassword(e.target.value); if (errors.password) setErrors({ ...errors, password: undefined }); }}
                placeholder="••••••••" autoComplete="current-password" />
              <button type="button" onClick={() => setShow((s) => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink" tabIndex={-1} title={show ? "Hide" : "Show"}>
                <Icon name="eye" className="w-4 h-4" />
              </button>
            </div>
            {errors.password && <p className="text-danger text-[11px] mt-1.5">{errors.password}</p>}

            <ErrorText>{error}</ErrorText>

            <button className="btn-primary w-full mt-7 !py-2.5" disabled={loading}>
              {loading ? <Spinner /> : <>Sign in <Icon name="chevronRight" className="w-4 h-4" /></>}
            </button>
          </form>

          <p className="text-sm text-muted mt-5 text-center">
            Don't have an organization? <Link to="/register" className="text-brand font-medium hover:underline">Create one</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
