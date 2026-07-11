import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Card, Spinner, RequiredMark, ErrorText, useToast, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// Format an ISO date for a <input type="datetime-local"> (local time), and back.
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function Toggle({ on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className={`w-11 h-6 rounded-full relative shrink-0 transition ${on ? "bg-brand" : "bg-surface2 border border-line"}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

export default function Maintenance() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ enabled: false, message: "", until: "", showCountdown: true });

  useEffect(() => {
    api.get("/maintenance")
      .then((d) => setForm({ enabled: !!d.enabled, message: d.message || "", until: toLocalInput(d.until), showCountdown: d.showCountdown !== false }))
      .catch(() => setError("Couldn't load the maintenance setting."))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setError("");
    // Validation: a message is mandatory when maintenance is turned on.
    if (form.enabled && !form.message.trim()) { setError("A maintenance message is required when maintenance mode is on."); return; }
    setSaving(true);
    try {
      const d = await api.put("/maintenance", {
        enabled: form.enabled,
        message: form.message.trim(),
        until: form.until ? new Date(form.until).toISOString() : null,
        showCountdown: form.showCountdown,
      });
      setForm((f) => ({ ...f, enabled: !!d.enabled, message: d.message || "", until: toLocalInput(d.until), showCountdown: d.showCountdown !== false }));
      toast.success(d.enabled ? "Maintenance mode is ON" : "Maintenance mode is OFF");
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  if (loading) return <div className="h-64 grid place-items-center"><Spinner className="w-6 h-6" /></div>;

  return (
    <div className="max-w-2xl">
      <PageHeader title="Maintenance mode" subtitle="Platform-wide. Only super admins can manage this." />

      <Card className="mb-4">
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <div className="text-sm font-semibold text-ink">Enable maintenance mode</div>
            <p className="text-xs text-muted mt-1 leading-relaxed">Blocks sign-in for all organizations and members, and logs out active non-admin sessions.</p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${form.enabled ? "bg-warn/15 text-warn" : "bg-ok/15 text-ok"}`}>
              {form.enabled ? "Maintenance active" : "Platform live"}
            </span>
            <Toggle on={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} />
          </div>
        </div>
      </Card>

      <div className="flex gap-2.5 items-start rounded-xl border border-brand/25 bg-brand/8 px-3.5 py-3 mb-4">
        <Icon name="shield" className="w-5 h-5 text-brand shrink-0 mt-0.5" />
        <p className="text-[13px] text-ink leading-relaxed"><b>Super admins are always excluded.</b> You can sign in and manage the platform at any time, even while maintenance is active.</p>
      </div>

      <Card>
        <label className="label">Message shown to users<RequiredMark /></label>
        <textarea className={`${inputCls(form.enabled && !form.message.trim())} min-h-[90px] resize-y`} value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })} maxLength={1000}
          placeholder="We're performing scheduled maintenance. We'll be back shortly — thanks for your patience." />
        <p className="text-[11px] text-muted mt-1">{form.message.length}/1000</p>

        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          <div>
            <label className="label">Estimated back online <span className="text-muted font-normal">(optional)</span></label>
            <input type="datetime-local" className={inputCls(false)} value={form.until} onChange={(e) => setForm({ ...form, until: e.target.value })} />
          </div>
          <div>
            <label className="label">Show countdown to users</label>
            <label className="flex items-center gap-2.5 rounded-lg border border-line bg-bg px-3 py-2.5 cursor-pointer">
              <input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4" checked={form.showCountdown} onChange={(e) => setForm({ ...form, showCountdown: e.target.checked })} />
              <span className="text-sm text-ink">Display the “back online” countdown</span>
            </label>
          </div>
        </div>

        <ErrorText>{error}</ErrorText>

        <div className="flex justify-end mt-5">
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? <Spinner /> : form.enabled ? "Save & turn on maintenance" : "Save changes"}
          </button>
        </div>
      </Card>
    </div>
  );
}
