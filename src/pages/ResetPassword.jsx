import { useEffect, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { api } from "../api.js";
import { useToast, Spinner, ErrorText, RequiredMark, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

function Shell({ children }) {
  return (
    <div className="h-full grid place-items-center p-6 bg-bg"
      style={{ backgroundImage: "radial-gradient(80% 60% at 50% 0%, rgb(var(--c-accent)/0.07), transparent 70%)" }}>
      <div className="w-full max-w-[380px]">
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

export default function ResetPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const token = params.get("token") || "";

  const [info, setInfo] = useState(null); // { email }
  const [loadErr, setLoadErr] = useState("");
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!token) { setLoadErr("This reset link is missing its token."); return; }
    api.get(`/auth/reset-password/${token}`).then(setInfo).catch((e) => setLoadErr(e.message));
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    const errs = validateRequired(form, { password: "New password", confirm: "Confirm password" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError("");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    if (form.password !== form.confirm) { setErrors({ confirm: "Passwords do not match" }); return; }
    setSaving(true);
    try {
      await api.post("/auth/reset-password", { token, password: form.password });
      toast.success("Password updated", "Sign in with your new password.");
      navigate("/login", { replace: true });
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
          <h1 className="text-xl font-bold text-ink">Link unavailable</h1>
          <p className="text-sm text-dim mt-2">{loadErr}</p>
          <Link to="/forgot-password" className="btn-primary w-full mt-6 !py-2.5 justify-center">Request a new link</Link>
        </div>
      </Shell>
    );
  }

  if (!info) return <Shell><div className="card p-8 grid place-items-center"><Spinner className="w-6 h-6" /></div></Shell>;

  return (
    <Shell>
      <form onSubmit={submit} className="card p-8">
        <h1 className="text-[24px] font-bold text-ink tracking-tight">Set a new password</h1>
        <p className="text-sm text-dim mt-1.5 mb-6">Choose a new password for <b className="text-ink">{info.email}</b>.</p>

        <label className="label">New password<RequiredMark /></label>
        <div className="relative">
          <input className={`${inputCls(errors.password)} !pr-10`} type={show ? "text" : "password"} value={form.password}
            onChange={(e) => { setForm({ ...form, password: e.target.value }); if (errors.password) setErrors({ ...errors, password: undefined }); }}
            placeholder="At least 8 characters" autoComplete="new-password" autoFocus />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink" tabIndex={-1}>
            <Icon name="eye" className="w-4 h-4" />
          </button>
        </div>
        {errors.password && <p className="text-danger text-[11px] mt-1.5">{errors.password}</p>}

        <label className="label mt-4">Confirm new password<RequiredMark /></label>
        <input className={inputCls(errors.confirm)} type={show ? "text" : "password"} value={form.confirm}
          onChange={(e) => { setForm({ ...form, confirm: e.target.value }); if (errors.confirm) setErrors({ ...errors, confirm: undefined }); }}
          placeholder="Re-enter your password" autoComplete="new-password" />
        {errors.confirm && <p className="text-danger text-[11px] mt-1.5">{errors.confirm}</p>}

        <ErrorText>{error}</ErrorText>
        <button className="btn-primary w-full mt-7 !py-2.5" disabled={saving}>
          {saving ? <Spinner /> : <>Update password <Icon name="chevronRight" className="w-4 h-4" /></>}
        </button>

        <p className="text-sm text-muted mt-5 text-center">
          <Link to="/login" className="text-brand font-medium hover:underline">Back to sign in</Link>
        </p>
      </form>
    </Shell>
  );
}
