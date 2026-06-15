import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { Spinner, ErrorText, RequiredMark, validateRequired, inputCls } from "../components/ui.jsx";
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

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const errs = validateRequired({ email }, { email: "Email" });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError(""); setLoading(true);
    try {
      await api.post("/auth/forgot-password", { email });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <Shell>
        <div className="card p-8 text-center">
          <div className="w-12 h-12 mx-auto grid place-items-center rounded-full bg-ok/12 text-ok mb-4"><Icon name="check" className="w-6 h-6" /></div>
          <h1 className="text-xl font-bold text-ink">Check your email</h1>
          <p className="text-sm text-dim mt-2">If an account exists for <b className="text-ink">{email}</b>, we've sent a link to reset your password. The link expires in 30 minutes.</p>
          <Link to="/login" className="btn-primary w-full mt-6 !py-2.5 justify-center">Back to sign in</Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <form onSubmit={submit} className="card p-8">
        <h1 className="text-[24px] font-bold text-ink tracking-tight">Forgot your password?</h1>
        <p className="text-sm text-dim mt-1.5 mb-6">Enter your email and we'll send you a link to reset it.</p>

        <label className="label">Email address<RequiredMark /></label>
        <div className="relative">
          <Icon name="users" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className={`${inputCls(errors.email)} !pl-9`} type="email" value={email}
            onChange={(e) => { setEmail(e.target.value); if (errors.email) setErrors({ ...errors, email: undefined }); }}
            placeholder="you@company.com" autoFocus autoComplete="username" />
        </div>
        {errors.email && <p className="text-danger text-[11px] mt-1.5">{errors.email}</p>}

        <ErrorText>{error}</ErrorText>
        <button className="btn-primary w-full mt-7 !py-2.5" disabled={loading || !email}>
          {loading ? <Spinner /> : <>Send reset link <Icon name="chevronRight" className="w-4 h-4" /></>}
        </button>

        <p className="text-sm text-muted mt-5 text-center">
          Remembered it? <Link to="/login" className="text-brand font-medium hover:underline">Sign in</Link>
        </p>
      </form>
    </Shell>
  );
}
