import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Skeleton, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

/* ---------------------------------------------------------------------------
 * Dependency Settings — super admin only.
 *
 * Everything here describes a PUBLIC data source, so it is one platform-wide
 * setting rather than one per organisation: "lodash 4.17.20 has GHSA-35jh" is
 * the same fact for every customer, and one token, one cache and one rate limit
 * serve all of them. What stays private is the finding, which lives on the
 * organisation's own Dependency Security page.
 *
 * The token is never sent back to the browser — the server returns its last
 * four characters and nothing else.
 * ------------------------------------------------------------------------- */

const CHECKS = [
  ["checkVulnerable", "Vulnerable packages", "GitHub Advisory · exact match against the lockfile version"],
  ["checkOutdated", "Outdated packages", "npm registry · how far behind the latest release"],
  ["checkUnused", "Unused dependencies", "Source scan only · no API call"],
  ["checkSuspicious", "Suspicious packages", "Install scripts, deprecated releases, brand-new packages, single maintainer"],
  ["checkTyposquatting", "Typosquatting names", "Needs the downloads API — one extra call per package"],
  ["checkConfusion", "Dependency confusion", "Internal scopes below, checked against the public registry and .npmrc"],
];

const asLines = (list) => (Array.isArray(list) ? list.join("\n") : "");

export default function DependencySettings() {
  const toast = useToast();
  const [cfg, setCfg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);
  const [token, setToken] = useState(""); // only ever holds a NEW token being typed
  const [scopes, setScopes] = useState("");
  const [allow, setAllow] = useState("");

  const load = () => {
    setLoading(true);
    api.get("/dependency-audit/settings")
      .then((r) => { setCfg(r); setScopes(asLines(r.internalScopes)); setAllow(asLines(r.unusedAllowlist)); })
      .catch((e) => toast.error("Could not load settings", e.message))
      .finally(() => setLoading(false));
  };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch) => setCfg((c) => ({ ...c, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const body = {
        enabled: cfg.enabled,
        cacheHours: Number(cfg.cacheHours) || 12,
        timeoutSeconds: Number(cfg.timeoutSeconds) || 10,
        concurrency: Number(cfg.concurrency) || 12,
        maxPackagesPerRun: Number(cfg.maxPackagesPerRun) || 1500,
        registryUrl: cfg.registryUrl,
        internalScopes: scopes.split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
        unusedAllowlist: allow.split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
        outdatedThreshold: cfg.outdatedThreshold,
      };
      for (const [key] of CHECKS) body[key] = cfg[key];
      if (token.trim()) body.githubToken = token.trim();
      const r = await api.put("/dependency-audit/settings", body);
      setCfg(r); setScopes(asLines(r.internalScopes)); setAllow(asLines(r.unusedAllowlist));
      setToken("");
      toast.success("Settings saved");
    } catch (e) { toast.error("Save failed", e.message); }
    finally { setSaving(false); }
  };

  const runTest = async () => {
    setTesting(true); setTest(null);
    try {
      const r = await api.post("/dependency-audit/settings/test", token.trim() ? { githubToken: token.trim() } : {});
      setTest(r);
      if (r.ok) toast.success("Connected", r.message);
      else toast.error("Connection failed", r.message);
    } catch (e) { toast.error("Connection failed", e.message); }
    finally { setTesting(false); }
  };

  const clearToken = async () => {
    setSaving(true);
    try {
      const r = await api.put("/dependency-audit/settings", { clearToken: true });
      setCfg(r); setToken(""); setTest(null);
      toast.success("Token removed", "GitHub is now called unauthenticated at 60 requests an hour.");
    } catch (e) { toast.error("Could not remove the token", e.message); }
    finally { setSaving(false); }
  };

  if (loading || !cfg) {
    return <div><PageHeader title="Dependency Settings" subtitle="Loading…" /><Skeleton className="h-64 w-full" /></div>;
  }

  const Row = ({ label, hint, children }) => (
    <div className="grid md:grid-cols-[260px_1fr] gap-4 py-4 border-b border-line last:border-b-0 items-start">
      <div>
        <p className="text-[12.5px] font-semibold text-ink">{label}</p>
        {hint && <p className="text-[11.5px] text-muted mt-1 leading-relaxed">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Dependency Settings"
        subtitle="The advisory sources, what is checked, and the limits. Applies to every organisation."
        actions={
          <label className="inline-flex items-center gap-2 text-[12.5px] font-semibold cursor-pointer">
            <input type="checkbox" checked={!!cfg.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
            Module enabled
          </label>
        } />

      <div className="card card-pad mb-4 flex items-start gap-3 border-brand/25">
        <div className="w-8 h-8 rounded-lg grid place-items-center bg-brand/15 text-brand shrink-0">🔑</div>
        <div className="text-[12.5px] text-dim">
          <b className="text-ink">Why this is one setting for the whole platform.</b> The advisory data is public and identical for every customer, so one token, one cache and one rate limit serve all of them. Findings stay private to each organisation — they are on that organisation's own Dependency Security page, and nothing here is readable from it.
        </div>
      </div>

      <div className="card card-pad mb-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted mb-1">GitHub Advisory Database</p>

        <Row label="Personal access token"
          hint="Classic or fine-grained, no scopes required — the advisory database is public. A token only lifts the rate limit from 60 to 5,000 requests an hour.">
          <div className="flex flex-wrap items-center gap-2">
            <input className="input !w-[340px]" type="password" autoComplete="off"
              placeholder={cfg.hasToken ? `Stored · ends ${cfg.tokenLast4} — type a new one to replace it` : "ghp_… (optional)"}
              value={token} onChange={(e) => setToken(e.target.value)} />
            <button className="btn-ghost" onClick={runTest} disabled={testing}>
              <Icon name="refresh" className="w-3.5 h-3.5" /> {testing ? "Testing…" : "Test connection"}
            </button>
            {cfg.hasToken && <button className="btn-ghost" onClick={clearToken} disabled={saving}>Remove</button>}
          </div>
          <p className="text-[11.5px] text-muted mt-2">
            Encrypted at rest, stored write-only, and never returned to this page — only the last four characters are shown.
          </p>
          {(test || cfg.lastTestStatus !== "untested") && (
            <div className={`mt-2.5 text-[12px] rounded-lg px-3 py-2 border ${
              (test ? test.ok : cfg.lastTestStatus === "success")
                ? "bg-ok/8 border-ok/30 text-dim" : "bg-danger/8 border-danger/30 text-dim"}`}>
              <b className="text-ink">{(test ? test.ok : cfg.lastTestStatus === "success") ? "Connected" : "Failed"}</b>
              {" · "}{test ? test.message : cfg.lastTestMessage}
              {test?.unauthenticated && " · no token — GitHub answers unauthenticated at 60 requests an hour"}
            </div>
          )}
        </Row>

        <Row label="Cache lifetime"
          hint="How long a package's advisories and registry facts are reused before they are fetched again. Shared across every organisation, so forty organisations using express cost one call, not forty.">
          <div className="flex items-center gap-2">
            <input className="input !w-24" type="number" min="1" max="168" value={cfg.cacheHours} onChange={(e) => set({ cacheHours: e.target.value })} />
            <span className="text-[12px] text-muted">hours</span>
          </div>
        </Row>

        <Row label="Request timeout" hint="Per outbound call, before it is abandoned and the package is reported as not checked.">
          <div className="flex items-center gap-2">
            <input className="input !w-24" type="number" min="2" max="60" value={cfg.timeoutSeconds} onChange={(e) => set({ timeoutSeconds: e.target.value })} />
            <span className="text-[12px] text-muted">seconds</span>
          </div>
        </Row>

        <Row label="Lookups at once"
          hint="The network calls are independent, so they run in parallel. Higher is faster; lower is gentler on the rate limit. 12 is a good balance.">
          <div className="flex items-center gap-2">
            <input className="input !w-24" type="number" min="1" max="32" value={cfg.concurrency ?? 12} onChange={(e) => set({ concurrency: e.target.value })} />
            <span className="text-[12px] text-muted">in parallel</span>
          </div>
        </Row>

        <Row label="Packages per run" hint="A ceiling, so one enormous repository cannot exhaust the hourly rate limit for everyone else. Above it a run finishes as partially checked rather than failing.">
          <div className="flex items-center gap-2">
            <input className="input !w-28" type="number" min="50" max="20000" value={cfg.maxPackagesPerRun} onChange={(e) => set({ maxPackagesPerRun: e.target.value })} />
            <span className="text-[12px] text-muted">packages</span>
          </div>
        </Row>
      </div>

      <div className="card card-pad mb-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted mb-1">npm registry</p>
        <Row label="Registry URL" hint="Change it only if you mirror npm internally.">
          <input className="input !w-[340px]" value={cfg.registryUrl || ""} onChange={(e) => set({ registryUrl: e.target.value })} />
        </Row>
        <Row label="Internal package scopes"
          hint="Names that should never resolve on the public registry. If one of them does, that is a dependency-confusion risk. One per line.">
          <textarea className="input !w-[420px] font-mono !text-[11.5px]" rows={4} value={scopes} onChange={(e) => setScopes(e.target.value)} placeholder="@yourcompany" />
        </Row>
      </div>

      <div className="card card-pad mb-4">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-muted mb-1">What to check</p>
        <Row label="Checks" hint="Each one is independent; turning one off stops its outbound calls too.">
          <div className="space-y-2">
            {CHECKS.map(([key, label, note]) => (
              <label key={key} className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" className="mt-0.5" checked={!!cfg[key]} onChange={(e) => set({ [key]: e.target.checked })} />
                <span>
                  <span className="text-[12.5px] font-semibold text-ink">{label}</span>
                  <span className="block text-[11.5px] text-muted">{note}</span>
                </span>
              </label>
            ))}
          </div>
        </Row>
        <Row label="Outdated threshold" hint="Below this, being behind is not reported — otherwise every repository reports hundreds of patch versions.">
          <select className="input !w-[280px]" value={cfg.outdatedThreshold} onChange={(e) => set({ outdatedThreshold: e.target.value })}>
            <option value="major">Major versions behind only</option>
            <option value="minor">Major or minor behind</option>
            <option value="any">Any version behind</option>
          </select>
        </Row>
        <Row label="Unused — never report these"
          hint="Build-only packages are legitimately never imported, so they are excluded rather than reported. One pattern per line; * is allowed.">
          <textarea className="input !w-[420px] font-mono !text-[11.5px]" rows={7} value={allow} onChange={(e) => setAllow(e.target.value)} />
        </Row>
      </div>

      <div className="card card-pad flex flex-wrap items-center gap-3">
        <span className="text-[11.5px] text-muted">
          {cfg.updatedAt ? <>Last saved {new Date(cfg.updatedAt).toLocaleString()}{cfg.updatedBy ? ` by ${cfg.updatedBy}` : ""}</> : "Not saved yet"}
        </span>
        <span className="flex-1" />
        <button className="btn-ghost" onClick={load} disabled={saving}>Reload</button>
        <button className="btn-primary" onClick={save} disabled={saving}>
          <Icon name="check" className="w-4 h-4" /> {saving ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
