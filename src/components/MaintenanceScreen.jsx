import { useEffect, useState } from "react";
import { Icon } from "./icons.jsx";

// Full-screen "under maintenance" lockout shown to everyone except super admins
// while maintenance mode is active. `onAdminSignIn` (optional) reveals the login
// form so a super admin can still sign in.
function useCountdown(until) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  if (!until) return null;
  const ms = new Date(until).getTime() - now;
  if (Number.isNaN(ms) || ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))} : ${pad(Math.floor((s % 3600) / 60))} : ${pad(s % 60)}`;
}

export default function MaintenanceScreen({ message, until, showCountdown, onAdminSignIn }) {
  const countdown = useCountdown(showCountdown ? until : null);
  return (
    <div className="h-full grid place-items-center bg-bg p-6"
      style={{ backgroundImage: "radial-gradient(80% 60% at 50% 0%, rgb(var(--c-accent)/0.07), transparent 70%)" }}>
      <div className="w-full max-w-[420px] text-center">
        <div className="inline-flex items-center gap-2.5 mb-6 justify-center">
          <div className="w-8 h-8 grid place-items-center rounded-lg text-white"
            style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
            <Icon name="scan" className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold text-ink">RepoGuard</span>
        </div>

        <div className="card p-8">
          <div className="w-16 h-16 mx-auto grid place-items-center rounded-2xl bg-warn/12 text-warn mb-4">
            <Icon name="settings" className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold text-ink tracking-tight">We'll be back soon</h1>
          <p className="text-sm text-dim mt-2.5 leading-relaxed whitespace-pre-line">
            {message || "We're performing scheduled maintenance. We'll be back shortly — thanks for your patience."}
          </p>

          {countdown && (
            <div className="mt-5 flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-surface2 border border-line">
              <Icon name="calendar" className="w-4 h-4 text-muted" />
              <span className="text-xs text-dim">Estimated back online in</span>
              <span className="text-sm font-semibold text-ink tabular-nums">{countdown}</span>
            </div>
          )}
        </div>

        {onAdminSignIn && (
          <p className="text-sm text-muted mt-5">
            Administrator? <button type="button" onClick={onAdminSignIn} className="text-brand font-medium hover:underline">Sign in here</button>
          </p>
        )}
      </div>
    </div>
  );
}
