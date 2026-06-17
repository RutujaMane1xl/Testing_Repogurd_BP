import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { useGuides } from "../guides.jsx";
import { useTheme } from "../theme.jsx";
import { PageHeader, Card, Badge, Field, Select, Spinner, ErrorText, useToast, validateRequired, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import PhoneInput from "../components/PhoneInput.jsx";

const TIMEZONES = ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Dubai", "Australia/Sydney"].map((v) => ({ value: v, label: v }));
const actionLabel = { login: "Signed in", logout: "Signed out", password_change: "Password changed", profile_update: "Profile updated" };

function parseUA(ua) {
  if (!ua) return "Unknown device";
  const browser = /Edg/.test(ua) ? "Edge" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" · ") || "Unknown device";
}

function SectionTitle({ icon, children }) {
  return (
    <div className="flex items-center gap-2 mb-4">
      <Icon name={icon} className="w-4 h-4 text-muted" />
      <h3 className="font-semibold text-ink text-sm">{children}</h3>
    </div>
  );
}

export default function Profile() {
  const { user, organizations, activeOrg, updateUser, logout } = useAuth();
  const { prefs, set, toggleTheme, accents } = useTheme();
  const guides = useGuides();
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({ name: "", phone: "", jobTitle: "", timezone: "UTC" });
  const [phoneValid, setPhoneValid] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileErrors, setProfileErrors] = useState({});
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [pwErrors, setPwErrors] = useState({});
  const [pwErr, setPwErr] = useState(""); const [savingPw, setSavingPw] = useState(false);
  const [activity, setActivity] = useState(null);

  useEffect(() => {
    if (user) setForm({ name: user.name || "", phone: user.phone || "", jobTitle: user.jobTitle || "", timezone: user.timezone || "UTC" });
  }, [user]);
  useEffect(() => { api.get("/auth/activity").then(setActivity).catch(() => setActivity([])); }, []);

  if (!user) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  // Role badge reflects the user's standing in their ACTIVE organization, not a
  // legacy global label: Super Admin → platform; org owner → Owner; otherwise the
  // org role name (or "Member" when no role is assigned).
  const activeOrgObj = (organizations || []).find((o) => String(o._id) === String(activeOrg));
  const roleLabel = user.isSuperAdmin ? "Super Admin" : activeOrgObj?.isOwner ? "Owner" : activeOrgObj?.role || "Member";

  const saveProfile = async () => {
    const errs = validateRequired(form, { name: "Full name" });
    setProfileErrors(errs);
    if (Object.keys(errs).length) return;
    if (!phoneValid) { toast.error("Invalid mobile number", "Please correct it before saving."); return; }
    setSavingProfile(true);
    try { const { user: u } = await api.put("/auth/profile", form); updateUser(u); toast.success("Profile updated"); }
    catch (e) { toast.error("Update failed", e.message); } finally { setSavingProfile(false); }
  };

  const changePw = async () => {
    setPwErr("");
    const errs = validateRequired(pw, {
      currentPassword: "Current password",
      newPassword: "New password",
      confirm: "Confirm new password",
    });
    setPwErrors(errs);
    if (Object.keys(errs).length) return;
    if (pw.newPassword.length < 8) return setPwErr("New password must be at least 8 characters.");
    if (pw.newPassword !== pw.confirm) return setPwErr("New password and confirmation do not match.");
    setSavingPw(true);
    try {
      await api.post("/auth/change-password", { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setPw({ currentPassword: "", newPassword: "", confirm: "" });
      setPwErrors({});
      toast.success("Password changed");
      api.get("/auth/activity").then(setActivity);
    } catch (e) { setPwErr(e.message); } finally { setSavingPw(false); }
  };

  const doLogout = async () => { await logout(); navigate("/login"); };

  return (
    <div className="max-w-4xl">
      <PageHeader title="My Profile" subtitle="Manage your account, security and preferences." />

      {/* identity header */}
      <Card className="mb-5">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="w-16 h-16 rounded-2xl grid place-items-center text-white text-2xl font-bold shrink-0"
            style={{ backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" }}>
            {(user.name || "?")[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-ink">{user.name}</h2>
            <p className="text-dim text-sm">{user.email}</p>
            <div className="flex items-center gap-2 mt-2">
              <Badge tone={user.isSuperAdmin ? "purple" : "blue"}>{roleLabel}</Badge>
              <Badge tone={user.status === "active" ? "green" : "slate"}>{user.status}</Badge>
            </div>
          </div>
          <div className="ml-auto">
            <button onClick={doLogout} className="btn-danger"><Icon name="logout" className="w-4 h-4" /> Logout</button>
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* contact info */}
        <Card>
          <SectionTitle icon="users">Contact information</SectionTitle>
          <div className="space-y-4">
            <Field label="Full name" required error={profileErrors.name}><input className={inputCls(profileErrors.name)} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); if (profileErrors.name) setProfileErrors({ ...profileErrors, name: undefined }); }} placeholder="Your full name" /></Field>
            <Field label="Email" hint="Email is managed by an administrator.">
              <input className="input opacity-60 cursor-not-allowed" value={user.email} disabled />
            </Field>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Mobile Number"><PhoneInput value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} onValidityChange={setPhoneValid} /></Field>
              <Field label="Job title"><input className="input" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} placeholder="Security Engineer" /></Field>
            </div>
            <Field label="Timezone"><Select value={form.timezone} onChange={(v) => setForm({ ...form, timezone: v })} options={TIMEZONES} /></Field>
            <button className="btn-primary" onClick={saveProfile} disabled={savingProfile || !form.name || !phoneValid}>{savingProfile ? <Spinner /> : "Save profile"}</button>
          </div>
        </Card>

        {/* preferences */}
        <Card>
          <SectionTitle icon="sliders">Preferences</SectionTitle>
          <div className="space-y-4">
            <div>
              <p className="text-xs text-muted mb-1.5">Theme</p>
              <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line">
                <button onClick={() => set({ theme: "light" })} className={`flex-1 px-3 py-1.5 rounded-md text-sm font-medium ${prefs.theme === "light" ? "bg-brand/15 text-ink" : "text-dim"}`}>☀ Light</button>
                <button onClick={() => set({ theme: "dark" })} className={`flex-1 px-3 py-1.5 rounded-md text-sm font-medium ${prefs.theme === "dark" ? "bg-brand/15 text-ink" : "text-dim"}`}>🌙 Dark</button>
              </div>
            </div>
            <div>
              <p className="text-xs text-muted mb-1.5">Accent color</p>
              <div className="flex gap-2">
                {accents.map((a) => (
                  <button key={a.id} onClick={() => set({ accent: a.id })} className="w-7 h-7 rounded-full transition"
                    style={{ background: a.hex, boxShadow: prefs.accent === a.id ? `0 0 0 2px rgb(var(--c-surface)),0 0 0 4px ${a.hex}` : "none" }} title={a.id} />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-muted mb-1.5">Font size</p>
                <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line text-sm">
                  {["sm", "md", "lg"].map((f) => <button key={f} onClick={() => set({ font: f })} className={`flex-1 py-1 rounded-md font-medium ${prefs.font === f ? "bg-brand/15 text-ink" : "text-dim"}`}>{f.toUpperCase()}</button>)}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted mb-1.5">Density</p>
                <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line text-xs">
                  {[["comfortable", "Comfort"], ["compact", "Compact"]].map(([d, l]) => <button key={d} onClick={() => set({ density: d })} className={`flex-1 py-1.5 rounded-md font-medium ${prefs.density === d ? "bg-brand/15 text-ink" : "text-dim"}`}>{l}</button>)}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-muted">Preferences are saved to this browser.</p>

            <div className="pt-3 mt-1 border-t border-line flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-ink">Reset guides</p>
                <p className="text-[11px] text-muted mt-0.5">Show every "How it works" guide again and restore any you've hidden or collapsed.</p>
              </div>
              <button className="btn-ghost !py-1.5 !px-3 text-xs shrink-0" onClick={async () => { await guides?.reset(); toast.success("Guides reset", "All How-it-works guides are visible again."); }}>
                <Icon name="refresh" className="w-3.5 h-3.5" /> Reset guides
              </button>
            </div>
          </div>
        </Card>

        {/* change password */}
        <Card>
          <SectionTitle icon="lock">Change password</SectionTitle>
          <div className="space-y-4">
            <Field label="Current password" required error={pwErrors.currentPassword}><input className={inputCls(pwErrors.currentPassword)} type="password" value={pw.currentPassword} onChange={(e) => { setPw({ ...pw, currentPassword: e.target.value }); if (pwErrors.currentPassword) setPwErrors({ ...pwErrors, currentPassword: undefined }); }} placeholder="Your current password" /></Field>
            <Field label="New password" required error={pwErrors.newPassword} hint="At least 8 characters."><input className={inputCls(pwErrors.newPassword)} type="password" value={pw.newPassword} onChange={(e) => { setPw({ ...pw, newPassword: e.target.value }); if (pwErrors.newPassword) setPwErrors({ ...pwErrors, newPassword: undefined }); }} placeholder="At least 8 characters" /></Field>
            <Field label="Confirm new password" required error={pwErrors.confirm}><input className={inputCls(pwErrors.confirm)} type="password" value={pw.confirm} onChange={(e) => { setPw({ ...pw, confirm: e.target.value }); if (pwErrors.confirm) setPwErrors({ ...pwErrors, confirm: undefined }); }} placeholder="Re-enter new password" /></Field>
            <ErrorText>{pwErr}</ErrorText>
            <button className="btn-primary" onClick={changePw} disabled={savingPw || !pw.currentPassword || !pw.newPassword}>{savingPw ? <Spinner /> : "Update password"}</button>
          </div>
        </Card>

        {/* activity log */}
        <Card>
          <SectionTitle icon="activity">Recent activity</SectionTitle>
          <div className="text-xs text-muted mb-3">Last sign-in: {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : "—"}{user.lastLoginIp ? ` · ${user.lastLoginIp}` : ""}</div>
          {activity === null ? <div className="py-6 grid place-items-center text-muted"><Spinner /></div> : activity.length === 0 ? (
            <p className="text-muted text-sm py-4">No activity recorded yet.</p>
          ) : (
            <div className="max-h-72 overflow-auto -mx-1">
              <table className="w-full text-sm">
                <tbody>
                  {activity.map((a) => (
                    <tr key={a._id} className="border-b border-line/60 last:border-0">
                      <td className="py-2.5 pr-2">
                        <p className="text-ink font-medium">{actionLabel[a.action] || a.action}</p>
                        <p className="text-[11px] text-muted">{parseUA(a.userAgent)} · {a.ip || "—"}</p>
                      </td>
                      <td className="py-2.5 text-right text-muted whitespace-nowrap text-xs">{new Date(a.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
