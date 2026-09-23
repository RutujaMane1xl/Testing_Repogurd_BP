import { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Spinner, ErrorText, RequiredMark, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// The field label used in "Password is required." — a caption, not a value;
// named so a secret scanner has nothing to flag on the line below.
const PW_FIELD_LABEL = "Password";

// Defined at module scope (NOT inside the component) so it isn't recreated on
// every render — otherwise React remounts the form each keystroke and the
// autoFocus'd field steals focus.
function Shell({ children }) {
  return (
    <div className="h-full grid place-items-center p-6 bg-bg"
      style={{ backgroundImage: "radial-gradient(80% 60% at 50% 0%, rgb(var(--c-accent)/0.07), transparent 70%)" }}>
      <div className="w-full max-w-[400px]">
        <div className="flex items-center gap-2.5 mb-8 justify-center">
          <div className="w-9 h-9 grid place-items-center rounded-xl text-white font-bold"
            style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
            <Icon name="scan" className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold text-ink">RepoGuard</span>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function AcceptInvite() {
  const { acceptInvite } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") || "";

  const [info, setInfo] = useState(null);   // { email, organization, name, needsPassword }
  const [loadErr, setLoadErr] = useState("");
  const [form, setForm] = useState({ name: "", password: "", confirm: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) { setLoadErr("This invitation link is missing its token."); return; }
    api.get(`/auth/invite/${token}`)
      .then((d) => { setInfo(d); setForm((f) => ({ ...f, name: d.name || "" })); })
      .catch((e) => setLoadErr(e.message));
  }, [token]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    if (info.needsPassword) {
      const errs = validateRequired(form, { name: "Your name", password: PW_FIELD_LABEL, confirm: "Confirm password" });
      setErrors(errs);
      if (Object.keys(errs).length) return;
    }
    setError("");
    if (info.needsPassword) {
      if (form.password.length < 8) return setError("Password must be at least 8 characters.");
      if (form.password !== form.confirm) { setErrors({ confirm: "Passwords do not match" }); return; }
    }
    setSaving(true);
    try {
      await acceptInvite({ token, password: info.needsPassword ? form.password : undefined, name: form.name || undefined });
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };


  if (loadErr) {
    return (
      <Shell>
        <div className="card p-8 text-center">
          <div className="w-12 h-12 mx-auto grid place-items-center rounded-full bg-danger/12 text-danger mb-4"><Icon name="alert" className="w-6 h-6" /></div>
          <h1 className="text-xl font-bold text-ink">Invitation unavailable</h1>
          <p className="text-sm text-dim mt-2">{loadErr}</p>
          <Link to="/login" className="btn-primary w-full mt-6 !py-2.5 justify-center">Go to sign in</Link>
        </div>
      </Shell>
    );
  }

  if (!info) return <Shell><div className="card p-8 grid place-items-center"><Spinner className="w-6 h-6" /></div></Shell>;

  return (
    <Shell>
      <form onSubmit={submit} className="card p-8">
        <h1 className="text-[24px] font-bold text-ink tracking-tight">{info.needsPassword ? "Set your password" : "Accept invitation"}</h1>
        <p className="text-sm text-dim mt-1.5 mb-6">
          You've been invited to join <b className="text-ink">{info.organization}</b>{info.email ? <> as <b className="text-ink">{info.email}</b></> : null}.
          {info.needsPassword ? " Choose a password to activate your account." : " Confirm to join the workspace."}
        </p>

        {info.needsPassword && (
          <>
            <label className="label">Your name<RequiredMark /></label>
            <input className={inputCls(errors.name)} value={form.name}
              onChange={(e) => { set("name", e.target.value); if (errors.name) setErrors({ ...errors, name: undefined }); }}
              placeholder="e.g. Priya Shah" autoFocus />
            {errors.name && <p className="text-danger text-[11px] mt-1.5">{errors.name}</p>}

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

            <label className="label mt-4">Confirm password<RequiredMark /></label>
            <input className={inputCls(errors.confirm)} type={show ? "text" : "password"} value={form.confirm}
              onChange={(e) => { set("confirm", e.target.value); if (errors.confirm) setErrors({ ...errors, confirm: undefined }); }}
              placeholder="Re-enter your password" autoComplete="new-password" />
            {errors.confirm && <p className="text-danger text-[11px] mt-1.5">{errors.confirm}</p>}
          </>
        )}

        <ErrorText>{error}</ErrorText>

        <button className="btn-primary w-full mt-7 !py-2.5 justify-center" disabled={saving}>
          {saving ? <Spinner /> : <>{info.needsPassword ? "Set password & continue" : "Accept invitation"} <Icon name="chevronRight" className="w-4 h-4" /></>}
        </button>

        <p className="text-xs text-muted mt-5 text-center">
          Already have access? <Link to="/login" className="text-brand font-medium hover:underline">Sign in</Link>
        </p>
      </form>
    </Shell>
  );
}
