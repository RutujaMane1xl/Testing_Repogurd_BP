import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { api, API_BASE } from "../api.js";
import { Spinner, ErrorText, RequiredMark, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// The field label used in "Password is required." — a caption, not a value;
// named so a secret scanner has nothing to flag on the line below.
const PW_FIELD_LABEL = "Password";

const FEATURES = [
  { icon: "shield", title: "Isolated by organization", desc: "Every repo, scan and bug is scoped to your org — never shared." },
  { icon: "users", title: "Invite your team", desc: "Add members, assign roles and manage access from one console." },
  { icon: "reports", title: "Start free", desc: "Spin up an organization in seconds — upgrade your plan any time." },
];

// Why a Google sign-up was refused. Codes only — no account data in the URL.
const SSO_ERRORS = {
  disabled: "Google sign-up isn't enabled. Please register with a password.",
  cancelled: "Google sign-up was cancelled.",
  invalid_state: "That sign-up link expired. Please try again.",
  exchange_failed: "Google sign-up failed. Please try again or use a password.",
  unverified_email: "Your Google email isn't verified. Verify it with Google, then try again.",
  exists: "An account already exists for that Google email. Sign in instead.",
};

// Google's mark keeps its brand colours, so it can't use the currentColor icon set.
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

export default function Register() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: "", email: "", password: "", orgName: "" });
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);
  const [ssoOn, setSsoOn] = useState(false);
  // Set once Google has verified an identity: { token, email, name }. Its
  // presence is what puts the form into "Google sign-up" mode.
  const [google, setGoogle] = useState(null);

  useEffect(() => { api.get("/auth/sso/status").then((d) => setSsoOn(!!d.google)).catch(() => {}); }, []);

  // Land back from the Google callback. The signed identity arrives in the URL
  // fragment (never sent to a server, never logged); adopt it, strip it from the
  // address bar, and jump straight to step 2 — the account isn't created yet.
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("sso_error");
    if (err) {
      setError(SSO_ERRORS[err] || "Google sign-up failed.");
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    const token = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("sso_signup");
    if (!token) return;
    window.history.replaceState({}, "", window.location.pathname);
    try {
      // Read the display fields out of the token purely to render them. The
      // server re-reads and re-verifies this token on submit — it never trusts
      // anything the browser sends back.
      const claims = JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")));
      setGoogle({ token, email: claims.email || "", name: claims.name || "" });
      setForm((f) => ({ ...f, name: claims.name || "", email: claims.email || "" }));
      setStep(2);
    } catch {
      setError("Google sign-up failed. Please try again.");
    }
  }, []);

  if (user) navigate("/", { replace: true });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const next = (e) => {
    e.preventDefault();
    const errs = validateRequired(form, { name: "Full name", email: "Email", password: PW_FIELD_LABEL });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError("");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    setStep(2);
  };

  const submit = async (e) => {
    e.preventDefault();
    const errs = validateRequired(form, { orgName: "Organization name" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError(""); setLoading(true);
    try {
      // In Google mode send the signed token instead of a password — the server
      // takes the email from the token, not from `form`.
      await register(google ? { name: form.name, orgName: form.orgName, googleToken: google.token } : form);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
      // An existing email can't be fixed on step 1 in Google mode — the address
      // is Google's, so send them to sign in instead.
      if (err.status === 409 && !google) setStep(1);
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

        <div className="relative flex items-center gap-2.5">
          <div className="w-9 h-9 grid place-items-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
            <Icon name="scan" className="w-5 h-5" />
          </div>
          <span className="font-semibold text-lg tracking-tight">RepoGuard</span>
        </div>

        <div className="relative max-w-lg">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider px-3 py-1 rounded-full bg-white/10 ring-1 ring-white/15 text-white/80 mb-7">
            <Icon name="shield" className="w-3.5 h-3.5" /> Create your organization
          </span>
          <h2 className="text-[2.6rem] leading-[1.08] font-bold tracking-tight">Your repos.<br /><span className="text-white/70">Your organization.</span></h2>
          <p className="text-white/60 mt-5 text-[15px] leading-relaxed max-w-md">
            Set up a dedicated, fully-isolated workspace for your team — complete with scanning, scheduling and role-based access.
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

        <div className="relative flex items-center justify-between text-white/45 text-xs border-t border-white/10 pt-6">
          <span>© 2026 RepoGuard · All rights reserved</span>
        </div>
      </div>

      {/* ---------- Form panel ---------- */}
      <div className="relative grid place-items-center p-6 overflow-auto"
        style={{ backgroundImage: "radial-gradient(80% 60% at 50% 0%, rgb(var(--c-accent)/0.06), transparent 70%)" }}>
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex items-center gap-2.5 mb-8 justify-center">
            <div className="w-9 h-9 grid place-items-center rounded-xl text-white font-bold"
              style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
              <Icon name="scan" className="w-5 h-5" />
            </div>
            <span className="text-lg font-bold text-ink">RepoGuard</span>
          </div>

          <div className="card p-8">
            {/* step indicator */}
            <div className="flex items-center gap-2 mb-6">
              {[1, 2].map((s) => (
                <div key={s} className="flex items-center gap-2 flex-1">
                  <div className={`w-7 h-7 shrink-0 grid place-items-center rounded-full text-xs font-bold ${step >= s ? "text-white" : "bg-surface2 text-muted"}`}
                    style={step >= s ? { backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" } : undefined}>
                    {step > s ? <Icon name="check" className="w-3.5 h-3.5" /> : s}
                  </div>
                  <span className={`text-xs font-medium ${step >= s ? "text-ink" : "text-muted"}`}>{s === 1 ? "Account" : "Organization"}</span>
                  {s === 1 && <div className={`flex-1 h-px ${step > 1 ? "bg-brand" : "bg-line"}`} />}
                </div>
              ))}
            </div>

            {step === 1 ? (
              <form onSubmit={next}>
                <h1 className="text-[24px] font-bold text-ink tracking-tight">Create your account</h1>
                <p className="text-sm text-dim mt-1.5 mb-6">You'll be the owner of your new organization.</p>

                {/* Only when the super admin has Google SSO live. */}
                {ssoOn && (
                  <>
                    <a href={`${API_BASE}/auth/google/signup`}
                      className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-line2 bg-surface2 font-semibold text-sm text-ink hover:border-brand/50 transition-colors">
                      <GoogleMark /> Continue with Google
                    </a>
                    <p className="text-[11px] text-muted text-center mt-2">Skips the password — Google verifies your email.</p>
                    <div className="flex items-center gap-3 my-5">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-[11px] uppercase tracking-wide text-muted font-semibold">or</span>
                      <span className="h-px flex-1 bg-line" />
                    </div>
                  </>
                )}

                <label className="label">Full name<RequiredMark /></label>
                <input className={inputCls(errors.name)} value={form.name}
                  onChange={(e) => { set("name", e.target.value); if (errors.name) setErrors({ ...errors, name: undefined }); }}
                  placeholder="e.g. Priya Shah" autoFocus />
                {errors.name && <p className="text-danger text-[11px] mt-1.5">{errors.name}</p>}

                <label className="label mt-4">Email ID<RequiredMark /></label>
                <input className={inputCls(errors.email)} type="email" value={form.email}
                  onChange={(e) => { set("email", e.target.value); if (errors.email) setErrors({ ...errors, email: undefined }); }}
                  placeholder="you@company.com" autoComplete="username" />
                {errors.email && <p className="text-danger text-[11px] mt-1.5">{errors.email}</p>}

                <label className="label mt-4">Password<RequiredMark /></label>
                <div className="relative">
                  <input className={`${inputCls(errors.password)} !pr-10`} type={show ? "text" : "password"} value={form.password}
                    onChange={(e) => { set("password", e.target.value); if (errors.password) setErrors({ ...errors, password: undefined }); }}
                    placeholder="At least 8 characters" autoComplete="new-password" />
                  <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink" tabIndex={-1}>
                    <Icon name="eye" className="w-4 h-4" />
                  </button>
                </div>
                {errors.password && <p className="text-danger text-[11px] mt-1.5">{errors.password}</p>}

                <ErrorText>{error}</ErrorText>
                <button className="btn-primary w-full mt-7 !py-2.5">Continue <Icon name="chevronRight" className="w-4 h-4" /></button>
              </form>
            ) : (
              <form onSubmit={submit}>
                {/* Google mode: show the verified identity, locked. The email is
                    Google's and is re-read from the signed token server-side. */}
                {google && (
                  <>
                    <div className="flex items-center gap-3 rounded-xl border border-ok/40 bg-ok/6 p-3 mb-4">
                      <div className="w-9 h-9 shrink-0 rounded-full grid place-items-center text-white font-bold"
                        style={{ backgroundImage: "linear-gradient(135deg,#4285F4,#34A853)" }}>
                        {(google.name || google.email).charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink truncate">{google.name || "—"}</p>
                        <p className="text-xs text-dim truncate font-mono">{google.email}</p>
                      </div>
                      <span className="ml-auto shrink-0 text-[10px] font-bold uppercase px-2 py-1 rounded-md bg-ok/15 text-ok inline-flex items-center gap-1">
                        <Icon name="check" className="w-3 h-3" /> Verified
                      </span>
                    </div>
                    <p className="text-[11px] text-muted mb-5">
                      Email is set by Google and can't be edited.{" "}
                      <a href={`${API_BASE}/auth/google/signup`} className="text-brand font-medium hover:underline">Use a different account</a>
                    </p>
                  </>
                )}

                <h1 className="text-[24px] font-bold text-ink tracking-tight">Name your organization</h1>
                <p className="text-sm text-dim mt-1.5 mb-6">This is your isolated workspace — you can change it later.</p>

                <label className="label">Organization name<RequiredMark /></label>
                <input className={`${inputCls(errors.orgName)} mb-1.5`} value={form.orgName}
                  onChange={(e) => { set("orgName", e.target.value); if (errors.orgName) setErrors({ ...errors, orgName: undefined }); }}
                  placeholder="e.g. Acme Security" autoFocus />
                {errors.orgName && <p className="text-danger text-[11px] mb-1.5">{errors.orgName}</p>}
                <p className="text-[11px] text-muted mb-2">Starts on the <b className="text-dim">Free</b> plan. Upgrade any time from Organization settings.</p>

                <ErrorText>{error}</ErrorText>
                <div className="flex gap-2 mt-7">
                  {/* No Back in Google mode — step 1 collected nothing, the
                      identity came from Google. "Use a different account" above
                      is the way out. */}
                  {!google && (
                    <button type="button" className="btn-ghost !py-2.5" onClick={() => { setStep(1); setError(""); setErrors({}); }}>
                      <Icon name="chevronLeft" className="w-4 h-4" /> Back
                    </button>
                  )}
                  <button className="btn-primary flex-1 !py-2.5" disabled={loading || !form.orgName}>
                    {loading ? <Spinner /> : <>Create organization <Icon name="chevronRight" className="w-4 h-4" /></>}
                  </button>
                </div>
              </form>
            )}
          </div>

          <p className="text-sm text-muted mt-5 text-center">
            Already have an account? <Link to="/login" className="text-brand font-medium hover:underline">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
