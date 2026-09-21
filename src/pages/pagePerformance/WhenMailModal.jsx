import { useEffect, useState } from "react";
import { api, qs } from "../../api.js";
import { Modal } from "../../components/ui.jsx";
import { Icon } from "../../components/icons.jsx";
import { ALERT_TYPE, fmtDT, fmtTime } from "./shared.jsx";

// Page Performance — "When is an email sent?": one window, in plain words,
// filled from the saved thresholds, rules and the recipients on screen — when
// an email goes out, which kinds exist and who gets each, what never sends
// one, an example timeline with the live values, and the last emails
// actually sent (the newest Alerts rows). Text only; nothing is changed here.

const RECEIVES = { // who is emailed per kind for each "Send them" choice — mirrors recipientsFor() in services/pagePerf/monitor.js; display only
  all: { warning: 1, slow: 1, critical: 1, escalation: 1, recovery: 1 },
  critical: { warning: 0, slow: 0, critical: 1, escalation: 1, recovery: "critical" },
  escalation: { warning: 0, slow: 0, critical: 0, escalation: 1, recovery: 0 },
};
const n = (c, w) => `${c} ${w}${c === 1 ? "" : "s"}`;
const sec = (v) => `${Number(v).toFixed(v % 1 ? 1 : 0)} s`;
const at = (base, min) => fmtTime(new Date(base.getTime() + min * 60000));

export function WhenMailModal({ open, onClose, data, admins, superAdmins = [], ctx, onTest, testing }) {
  const [last, setLast] = useState(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.get("/page-performance/alerts" + qs({ page: 1, pageSize: 3, sort: "createdAt", dir: "desc", organization: "all" })).then((r) => alive && setLast(r.rows || [])).catch(() => alive && setLast([]));
    return () => { alive = false; };
  }, [open]);
  if (!open || !data) return null;
  const t = data.global.thresholds.pageLoad, R = data.global.rules;
  const rec = RECEIVES[admins.copy] || RECEIVES.all;
  const devPages = (data.pages || []).filter((p) => p.developers?.length).length;
  const devs = devPages ? `the page's developers (set on ${n(devPages, "page")})` : "the page's developers (none set)";
  const list = admins.list.length ? admins.list.join(", ") : "no Email IDs yet";
  const supers = admins.supers && superAdmins.length ? ` + ${n(superAdmins.length, "super admin user")}` : "";
  const to = (k) => (rec[k] === 1 ? `${list}${supers} · ${devs}` : rec[k] === "critical" ? `${list}${supers} for critical incidents · ${devs}` : `${devs} only`);
  const recoveryOn = R.recoveryEmail !== false;
  const base = new Date(); base.setHours(10, 0, 0, 0);
  const email = R.consecutiveMinutes, esc = R.consecutiveMinutes + R.escalationMinutes, fixed = esc + 15, res = fixed + R.resolveMinutes;
  const kinds = [
    ["critical", "Critical alert", <>Slowest opens over <b>{sec(t.critical)}</b> for <b>{n(R.consecutiveMinutes, "minute")}</b> in a row (≥ {R.minLoads} opens) → an incident opens</>, to("critical")],
    ["slow", "Slow alert", <>Over <b>{sec(t.slow)}</b> for <b>{n(R.consecutiveMinutes, "minute")}</b> in a row</>, to("slow")],
    ["warning", "Warning alert", <>Over <b>{sec(t.warning)}</b> for <b>{n(R.warningMinutes, "minute")}</b> in a row</>, to("warning")],
    ["slow", "Worsening", <>An open incident climbs a level (Warning → Slow → Critical) — one email per level, never the same level twice</>, "the same as that level's alert"],
    ["escalation", "Escalation", <>Still open <b>{n(R.escalationMinutes, "minute")}</b> after it started — sent once</>, `${list}${supers} always · ${devs}`],
    ["recovery", "Recovered", <>Back under <b>{sec(t.warning)}</b> for <b>{n(R.resolveMinutes, "minute")}</b> in a row (or no opens for {R.resolveMinutes} minutes) → incident resolved</>, recoveryOn ? to("recovery") : "nobody — the recovery email is off in Thresholds & Rules"],
    ["suppressed", "Test email", <>Only when you press "Send test email" here</>, "the Email IDs you enter"],
  ];
  const nots = [
    ["Failed requests", "(error 500, no reply) — they colour the page Critical and show in “How to resolve”, but the monitor does not watch them."],
    ["TTFB, LCP, database or API limits", "— colours and reports only."],
    ["A short slow moment", `— slow for 1–${Math.max(1, R.consecutiveMinutes - 1)} minutes, then fine: nothing.`],
    [`Fewer than ${R.minLoads} opens`, `in the ${R.windowMinutes}-minute window — one person's slow open is not a pattern.`],
    ["Monitoring paused", "for the page or the organization."],
    [`A repeat within ${R.cooldownMinutes} minutes`, "— recorded as “suppressed” in the Alerts tab, not sent."],
  ];
  const H = ({ children }) => <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-1.5">{children}</p>;
  const B = ({ children }) => <b className="text-ink font-semibold">{children}</b>;
  return (
    <Modal open={open} onClose={onClose} size="xl" title="When is an email sent?"
      footer={<>
        <span className="mr-auto text-[11.5px] text-muted self-center">Numbers come from Thresholds &amp; Rules and the recipients on this page — change them there and this window follows.</span>
        {ctx?.goTab && <button type="button" className="btn-ghost" onClick={() => { onClose(); ctx.goTab("thresholds"); }}>Thresholds &amp; Rules →</button>}
        {ctx?.goTab && <button type="button" className="btn-ghost" onClick={() => { onClose(); ctx.goTab("alerts"); }}>All emails (Alerts tab) →</button>}
        {onTest && <button type="button" className="btn-primary inline-flex items-center gap-2" onClick={onTest} disabled={testing}><Icon name="send" className="w-4 h-4" /> {testing ? "Sending…" : "Send test email"}</button>}
      </>}>
      <div className="space-y-4">
        {/* the one-line answer */}
        <div className="flex items-start gap-3 rounded-xl border border-line2 bg-surface2 px-3.5 py-3">
          <span className="w-10 h-10 rounded-xl grid place-items-center bg-brand/15 text-brand shrink-0"><Icon name="mail" className="w-5 h-5" /></span>
          <div>
            <p className="text-[15px] font-bold text-ink">Only when a page has been slow for several minutes in a row.</p>
            <p className="text-[12.5px] text-dim leading-relaxed mt-0.5">Every minute RepoGuard checks each page: are the slowest opens over the limit? After <B>{n(R.consecutiveMinutes, "minute")} in a row</B> over <B>{sec(t.critical)}</B> (Critical) or <B>{sec(t.slow)}</B> (Slow), or <B>{n(R.warningMinutes, "minute")}</B> over <B>{sec(t.warning)}</B> (Warning), it opens an incident and emails <B>{list}</B> at once. A red or amber colour on a page by itself never sends an email — only this rule does.</p>
          </div>
        </div>

        {/* minute by minute */}
        <div>
          <H>How it works, minute by minute</H>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[["Every minute", "the monitor looks at each page, per organization."], [`Last ${R.windowMinutes} minutes`, `it takes the opens of the last ${R.windowMinutes} minutes — at least ${R.minLoads} of them, or the minute is skipped.`], ["Slowest 5 of 100", `the time the slowest opens took (P95) is compared with ${sec(t.warning)} · ${sec(t.slow)} · ${sec(t.critical)}.`], ["In a row", `over the limit ${R.consecutiveMinutes} minutes running (${R.warningMinutes} for Warning) → an incident opens.`], ["Email", `sent straight away, PDF report attached. Never twice within ${R.cooldownMinutes} minutes.`]].map(([h, d], i) => (
              <div key={h} className={`relative rounded-lg border px-2.5 py-2 pt-3 text-[11.5px] text-dim ${i === 4 ? "border-brand/50 bg-brand/10" : "border-line bg-bg"}`}>
                <span className="absolute -top-2 left-2 w-[18px] h-[18px] rounded-full bg-brand text-white text-[10px] font-extrabold grid place-items-center">{i + 1}</span>
                <b className="block text-ink text-[12px] mb-0.5">{h}</b>{d}
              </div>
            ))}
          </div>
        </div>

        {/* the kinds */}
        <div>
          <H>The emails that exist — and who gets each</H>
          <div className="overflow-x-auto rounded-lg border border-line"><table className="w-full text-[12.5px]">
            <thead><tr>{["Email", "Sent when", "To"].map((h) => <th key={h} className="text-left text-[10.5px] font-semibold uppercase tracking-wider text-muted px-2.5 py-1.5 bg-surface2 border-b border-line">{h}</th>)}</tr></thead>
            <tbody>
              {kinds.map(([k, label, when, who], i) => (
                <tr key={i} className="border-b border-line last:border-0 align-top">
                  <td className="px-2.5 py-2 font-semibold text-ink whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><i className={`w-2 h-2 rounded-full ${{ red: "bg-danger", orange: "bg-[#ea580c]", yellow: "bg-warn", green: "bg-ok", slate: "bg-muted" }[ALERT_TYPE[k]?.[1]] || "bg-brand"}`} />{label}</span></td>
                  <td className="px-2.5 py-2 text-dim [&_b]:text-ink [&_b]:font-semibold">{when}</td>
                  <td className="px-2.5 py-2 text-dim">{who}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="text-[11.5px] text-muted mt-1.5">Super admin copy: {admins.supers ? "on" : "off"} · Never emailed: {admins.never.length ? admins.never.join(", ") : "nobody"} · Organization owner: only where "Owner emailed" is on · PDF report: {[admins.pdf.alerts && "alerts", admins.pdf.escalation && "escalation", admins.pdf.recovery && "recovery", admins.pdf.test && "test emails"].filter(Boolean).join(", ") || "never attached"}.</p>
        </div>

        {/* what does not */}
        <div>
          <H>What does NOT send an email</H>
          <div className="grid sm:grid-cols-2 gap-2">
            {nots.map(([b, d]) => <div key={b} className="flex gap-2 items-start rounded-lg border border-line bg-bg px-2.5 py-2 text-[12px] text-dim"><span className="text-danger font-extrabold shrink-0">✕</span><span><B>{b}</B> {d}</span></div>)}
          </div>
        </div>

        {/* an example with the live values */}
        <div>
          <H>An example with today's values</H>
          <div className="rounded-lg border border-line bg-bg px-3 py-2.5 space-y-2">
            {[[0, "!", "bg-danger/15 border-danger text-danger", `The Reports page starts taking ${sec(t.critical + 1)} to open for an organization`, `each minute-check from ${at(base, 1)} sees P95 over ${sec(t.critical)} with at least ${R.minLoads} opens`],
              [email, "✉", "bg-brand border-brand text-white", `${R.consecutiveMinutes}th minute in a row → Critical incident opens → email to ${list}`, `with the PDF report; no repeat before ${at(base, email + R.cooldownMinutes)}`],
              [esc, "⇧", "bg-surface2 border-line2 text-dim", `Still open after ${R.escalationMinutes} minutes → escalation email`, "sent once"],
              [fixed, "✓", "bg-surface2 border-line2 text-dim", `Fixed — the page is back under ${sec(t.warning)}`, `the ${R.resolveMinutes}-minute count starts`],
              [res, "✉", "bg-ok/15 border-ok text-ok", recoveryOn ? "Resolved → “fast again” email" : "Resolved — no recovery email (it is off)", "the incident closes"]].map(([m, g, cls, h, d]) => (
              <div key={h} className="grid grid-cols-[76px_20px_1fr] gap-2 items-start">
                <span className="font-mono text-[11px] text-dim pt-0.5">{at(base, m)}</span>
                <span className={`w-5 h-5 rounded-full border grid place-items-center text-[10px] font-bold ${cls}`}>{g}</span>
                <span><b className="block text-[12px] text-ink">{h}</b><span className="text-[11.5px] text-muted">{d}</span></span>
              </div>
            ))}
          </div>
        </div>

        {/* the last emails actually sent */}
        <div>
          <H>The last emails actually sent</H>
          <div className="rounded-lg border border-line px-3 py-1 text-[12px] text-dim">
            {last == null ? <p className="py-1.5 text-muted">Loading…</p> : !last.length ? <p className="py-1.5 text-muted">No email has been sent yet.</p> : last.map((a) => (
              <p key={a._id} className="py-1.5 border-t border-line first:border-t-0"><B>{ALERT_TYPE[a.type]?.[0] || a.type}</B> · {a.pageName || a.route}{a.organization?.name ? ` · ${a.organization.name}` : ""} · {fmtDT(a.createdAt)} · {a.status === "sent" ? `to ${(a.recipients || []).join(", ")} · sent` : `${a.status}${a.reason ? ` — ${a.reason}` : ""}`}</p>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
