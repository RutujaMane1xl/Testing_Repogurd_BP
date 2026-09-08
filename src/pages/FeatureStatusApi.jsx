import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Spinner, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// The exact body the other company receives. Kept as valid JSON — no comments —
// so the Copy button hands their developer something they can paste and parse.
const SAMPLE = `{
  "project": "bizzfly/website",
  "users": ["riya@bizzfly.com", "amit@bizzfly.com"],
  "found": [
    {
      "ref": "pricing-plans",
      "matched": "featureos:pricing-plans@1.2.0",
      "files": ["src/Pricing.tsx", "src/pricing.css"],
      "hits": 2
    },
    {
      "ref": "chat-inbox",
      "matched": "featureos:chat-inbox@1.0.0",
      "files": ["src/Inbox.tsx"],
      "hits": 1
    }
  ],
  "scannedAt": "2026-09-07T10:00:00Z"
}`;

// The top-level keys the receiving company's own sample showed. Anything we
// send beyond these is flagged on the page, because a strict validator rejects
// unknown fields and that is invisible from a bare "400 Bad Request".
const THEIR_KEYS = ["project", "users", "found", "scannedAt"];

const FIELDS = [
  ["project", <><b className="text-ink font-semibold">Organisation slug and repository</b>, e.g. <code>bizzfly/website</code>. One delivery covers one repository, so this is what the receiver files it under.</>],
  ["users", <>Email addresses of the developers assigned to that project.</>],
  ["found[]", <>Only the features that <b className="text-ink font-semibold">are</b> implemented. Empty when a repository has none.</>],
  ["found[].ref", <>The feature key without the prefix, e.g. <code>pricing-plans</code>.</>],
  ["found[].matched", <>The marker exactly as written in the code, including any version after the <code>@</code>.</>],
  ["found[].files", <>Every file the marker was found in.</>],
  ["found[].hits", <>How many times it was found across those files.</>],
  ["scannedAt", <>When the scan finished, ISO 8601.</>],
];

function when(d) {
  if (!d) return "";
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return "";
  const p = new Intl.DateTimeFormat("en-US", {
    day: "2-digit", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(t).reduce((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.day} ${p.month}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

function Row({ label, children }) {
  return (
    <div className="mb-4 last:mb-0">
      <span className="text-xs font-semibold text-dim block mb-1.5">{label}</span>
      {children}
    </div>
  );
}

// Read-only value box, styled apart from the editable inputs.
function Ro({ children, wrap = false }) {
  return (
    <div className={`flex items-center gap-2.5 rounded-lg border border-line bg-surface2 px-3 py-2.5
                     font-mono text-[11.5px] text-ink ${
      // A receiver's rejection message can be a sentence, so that one box wraps
      // instead of hiding the reason off the right-hand edge.
      wrap ? "flex-wrap break-words" : "overflow-x-auto whitespace-nowrap"}`}>
      {children}
    </div>
  );
}

// Webhook Settings — super admin only.
//
// ONE outbound URL for every organisation. After any scan, manual or scheduled,
// that repository's result is posted there. The bearer token is issued by the
// receiving company and pasted in here; it is stored encrypted and never read
// back out, so the box below starts empty even when a token is saved.
export default function FeatureStatusApi() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const isSuper = !!user?.isSuperAdmin;

  const [cfg, setCfg] = useState(null);
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState("");
  // Prefer the real body once there is one — during setup that is the only
  // thing worth looking at.
  const [view, setView] = useState("real");

  // The token is never returned, so its box is always cleared on load — what is
  // saved is described by `tokenPreview` instead.
  const load = (c) => { setCfg(c); setUrl(c.webhook?.url || ""); setToken(""); };

  useEffect(() => {
    if (!isSuper) return;
    api.get("/feature-api-keys").then(load).catch(() => setCfg({}));
  }, [isSuper]);

  if (!isSuper) {
    return (
      <div>
        <PageHeader title="Webhook Settings" subtitle="Platform integration." />
        <Card><p className="text-dim text-sm">This page is for super admins.</p></Card>
      </div>
    );
  }
  if (!cfg) return <Spinner />;

  const run = async (kind, fn) => {
    setBusy(kind); setMsg(null);
    try {
      const r = await fn();
      // Every one of these returns the whole config, so the page and the server
      // stay in step without a second request.
      load(r);
      setMsg({ ok: r.ok !== false, text: r.message });
    } catch (e) {
      setMsg({ ok: false, text: e.data?.message || e.data?.error || e.message });
    } finally { setBusy(""); }
  };

  const saveUrl = () => run("url", () => api.put("/feature-api-keys/webhook", { url }));
  const test = () => run("test", () => api.post("/feature-api-keys/webhook/test"));

  const saveToken = async () => {
    // An empty box with a token already saved would silently switch deliveries
    // off, so that path asks first.
    if (!token.trim() && cfg.hasToken) {
      const ok = await confirm({
        title: "Clear the token?",
        message: "Deliveries stop until a new token is saved, and the read-only API stops accepting the old one.",
        confirmText: "Clear token",
        danger: true,
      });
      if (!ok) return;
    } else if (!token.trim()) {
      return; // nothing typed, nothing stored — no-op
    }
    run("token", () => api.put("/feature-api-keys/token", { token }));
  };

  const reset = () => { setUrl(cfg.webhook?.url || ""); setToken(""); setMsg(null); };

  // The real body of the last attempt, pretty-printed. Falls back to the raw
  // string if it will not parse — a truncated body is still worth reading.
  const raw = cfg.webhook?.lastBody || "";
  let real = "";
  let realObj = null;
  if (raw) {
    try {
      realObj = JSON.parse(raw);
      real = JSON.stringify(realObj, null, 2);
    } catch {
      real = raw;
    }
  }

  const showReal = view === "real" && !!real;
  const shown = showReal ? real : SAMPLE;

  // Which top-level fields we send that their documented sample never showed.
  // Computed from the real body so it cannot drift from what is actually sent.
  const extraKeys = realObj ? Object.keys(realObj).filter((k) => !THEIR_KEYS.includes(k)) : [];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown);
      toast.success("Copied", "The sample payload is on your clipboard.");
    } catch {
      toast.error("Could not copy", "Select the JSON and copy it manually.");
    }
  };

  const hook = cfg.webhook || {};
  const active = !!cfg.active;

  // Say what a failure actually means. A 401 is by far the most common one and
  // reads as a RepoGuard fault when it is really their server refusing the
  // token, so it gets named rather than left as a bare status code.
  const hint = hook.lastAt && !hook.lastOk
    ? !cfg.hasToken
      ? "No token is saved, so nothing is being sent. Paste the token the other company issued you."
      : /401|403/.test(String(hook.lastMessage))
        ? "Their server rejected the token. Check you saved the token they issued, and that they expect it as Authorization: Bearer."
        : null
    : null;

  return (
    <div>
      <PageHeader
        title="Webhook Settings"
        subtitle="One address for every organisation. After any scan — started by hand or by a schedule — that repository's scan result is sent there."
      />

      {msg && (
        <div className={`flex items-start gap-2.5 rounded-xl px-4 py-3 mb-5 text-sm border ${
          msg.ok ? "text-ok border-ok/30 bg-ok/10" : "text-danger border-danger/30 bg-danger/10"}`}>
          <Icon name={msg.ok ? "check" : "alert"} className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="min-w-0">{msg.text}</span>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-5 items-start">

        {/* ── configuration ─────────────────────────────────────── */}
        <div className="card">
          <div className="px-5 pt-5 pb-4">
            <h3 className="text-[17px] font-bold text-ink tracking-tight">Webhook Configuration</h3>
            <p className="text-[13px] text-dim mt-1">
              Configure the secure endpoint credentials used to share repository scan results with another software
              system.
            </p>
          </div>

          <div className="px-5 pb-5">
            <Row label="Webhook URL">
              <input
                className="input font-mono text-[11.5px]"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://external-system.example.com/api/scan-results"
              />
            </Row>

            <Row label="Bearer Token">
              <div className="flex gap-2">
                <input
                  className="input"
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  autoComplete="off"
                  placeholder={cfg.hasToken ? `Saved · ${cfg.tokenPreview}` : "Enter secure bearer token"}
                />
                <button type="button" className="btn-ghost shrink-0 text-xs" onClick={() => setShowToken((v) => !v)}>
                  <Icon name="eye" className="w-3.5 h-3.5" /> {showToken ? "Hide" : "Show"}
                </button>
                <button className="btn-ghost shrink-0 text-xs" onClick={saveToken} disabled={!!busy}>
                  {busy === "token" ? <Spinner /> : "Save token"}
                </button>
              </div>
            </Row>

            <div className="flex items-start gap-2.5 rounded-lg border border-brand/30 bg-brand/[.08] px-3.5 py-3
                            text-[12.5px] text-brand leading-relaxed">
              <Icon name="lock" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                The token is issued by the other company and stored <b className="font-semibold">encrypted</b>. It is
                never returned in plain text by the API — leave the box empty to keep the saved one.
              </span>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button className="btn-ghost text-xs" onClick={reset} disabled={!!busy}>Cancel</button>
              <button className="btn-primary" onClick={saveUrl} disabled={!!busy}>
                {busy === "url" ? <Spinner /> : "Save Configuration"}
              </button>
            </div>
          </div>
        </div>

        {/* ── status ────────────────────────────────────────────── */}
        <div className="card">
          <div className="px-5 pt-5 pb-4">
            <h3 className="text-[17px] font-bold text-ink tracking-tight">Webhook Status</h3>
            <p className="text-[13px] text-dim mt-1">Current integration and repository-scan delivery status.</p>
          </div>

          <div className="px-5 pb-5">
            <div className="mb-4">
              <Badge tone={active ? "green" : "slate"} dot>
                {active ? "Configuration Active" : hook.url ? "Token required" : "Not configured"}
              </Badge>
            </div>

            <Row label="Delivery Target">
              <Ro>
                <span className="text-[10px] font-sans font-bold tracking-wide px-1.5 py-0.5 rounded
                                 bg-ok/15 text-ok shrink-0">POST</span>
                <span className="text-dim">{hook.url || "Not set"}</span>
              </Ro>
            </Row>

            <Row label="Delivery Event"><Ro>repository.scan.completed</Ro></Row>

            <Row label="Scan Types">
              <Ro>Manual Scan <span className="text-muted px-1">|</span> System / Scheduled Scan</Ro>
            </Row>

            <Row label="Last Delivery">
              <Ro wrap>
                {hook.lastAt ? (
                  <>
                    <span className={hook.lastOk ? "text-ok" : "text-danger"}>{hook.lastMessage}</span>
                    <span className="text-muted">·</span>
                    <span className="text-dim">{when(hook.lastAt)}</span>
                    {hook.lastTarget && (<><span className="text-muted">·</span>
                      <span className="text-dim">{hook.lastTarget}</span></>)}
                  </>
                ) : <span className="text-muted">Nothing sent yet</span>}
              </Ro>
              {hint && (
                <p className="text-[11.5px] text-warn mt-2 leading-relaxed flex items-start gap-1.5">
                  <Icon name="alert" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{hint}</span>
                </p>
              )}
            </Row>

            <div className="flex justify-end mt-5">
              <button className="btn-ghost text-xs" onClick={test} disabled={!!busy || !hook.url}>
                {busy === "test" ? <Spinner /> : <><Icon name="send" className="w-3.5 h-3.5" /> Send test delivery</>}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── sample payload ──────────────────────────────────────── */}
      <div className="card mt-5">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-4">
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold text-ink tracking-tight">Webhook Payload</h3>
            <p className="text-[13px] text-dim mt-1 max-w-3xl">
              {showReal
                ? <>The exact JSON posted on the last attempt — <b className="text-ink font-semibold">{hook.lastTarget}</b>, {when(hook.lastAt)}. This is what their server received.</>
                : <>The JSON structure sent to the external system after a repository scan. It supports organization-wise, project-wise, developer-wise and feature implementation results.</>}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {real && (
              <div className="flex rounded-lg border border-line overflow-hidden text-[11.5px]">
                {[["real", "Last sent"], ["example", "Example"]].map(([k, label]) => (
                  <button key={k} onClick={() => setView(k)}
                    className={`px-2.5 py-1.5 font-medium ${
                      view === k ? "bg-brand/15 text-brand" : "text-dim hover:text-ink"}`}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            <button className="btn-ghost text-xs" onClick={copy}>
              <Icon name="file" className="w-3.5 h-3.5" /> Copy JSON
            </button>
          </div>
        </div>

        <div className="px-5 pb-5">
          <pre className="rounded-xl bg-[#131c31] text-[#cbd5e1] p-5 overflow-x-auto max-h-[420px]
                          font-mono text-[11.5px] leading-relaxed">{shown}</pre>

          {showReal && extraKeys.length > 0 && (
            <div className="mt-3 flex items-start gap-2.5 rounded-lg border border-warn/30 bg-warn/[.08]
                            px-3.5 py-3 text-[12px] text-warn leading-relaxed">
              <Icon name="alert" className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                <b className="font-semibold">Fields beyond the sample they documented:</b>{" "}
                <span className="font-mono">{extraKeys.join(", ")}</span>. Their sample showed only{" "}
                <span className="font-mono">{THEIR_KEYS.join(", ")}</span> — so if their endpoint rejects unknown
                fields, one of these is the cause.
              </span>
            </div>
          )}

          <div className="mt-4 rounded-xl border border-line overflow-hidden">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-surface2">
                  <th className="text-left text-[10px] font-bold uppercase tracking-wider text-muted px-4 py-2.5 w-1/4">Field</th>
                  <th className="text-left text-[10px] font-bold uppercase tracking-wider text-muted px-4 py-2.5">Meaning</th>
                </tr>
              </thead>
              <tbody>
                {FIELDS.map(([name, meaning]) => (
                  <tr key={name} className="border-t border-line">
                    <td className="px-4 py-2.5 font-mono text-[11.5px] text-ink whitespace-nowrap align-top">{name}</td>
                    <td className="px-4 py-2.5 text-dim align-top">{meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[11.5px] text-muted mt-4 leading-relaxed">
            Their endpoint must accept <b className="text-ink font-semibold">POST</b>, check
            <code> Authorization: Bearer &lt;token&gt;</code>, and reply 2xx within 10 seconds. Failures are retried
            three times; a 4xx is not retried. Every scan resends that repository in full, so they should upsert on{" "}
            <code>project</code> + <code>ref</code> rather than insert. Only implemented features are sent — a
            feature that disappears from <code>found</code> is one that is no longer in the code. A slow or broken
            receiver can never delay a scan, fail one, or change a finding.
          </p>
        </div>
      </div>
    </div>
  );
}
