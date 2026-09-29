import { useCallback, useEffect, useRef, useState } from "react";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Card, Badge, Field, Spinner, useToast, useConfirm } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

// Small toggle switch (matches the one on AI Assistant / Settings).
function Switch({ on, onChange, title }) {
  return (
    <button type="button" title={title} onClick={onChange}
      className={`relative w-8 h-[18px] rounded-full transition shrink-0 ${on ? "bg-ok" : "bg-line2"}`}>
      <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

// One figure in the status strip. Kept deliberately plain: these are read at a
// glance, so the number carries the weight and everything else recedes.
function Stat({ label, children, note, last }) {
  return (
    <div className={`px-4 py-3 flex flex-col gap-0.5 ${last ? "" : "border-b lg:border-b-0 lg:border-r border-line"}`}>
      <span className="text-[10px] font-bold tracking-[.09em] uppercase text-muted">{label}</span>
      {children}
      {note && <span className="text-[11.5px] text-muted">{note}</span>}
    </div>
  );
}

// "03 Sep 2026, 2:14 PM" — matches the format used in report emails.
function when(d) {
  if (!d) return null;
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return null;
  const p = new Intl.DateTimeFormat("en-US", {
    day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).formatToParts(t).reduce((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} ${String(p.dayPeriod).toUpperCase()}`;
}

// PLATFORM feature catalogue — super admin only. One endpoint is configured here
// for the whole platform, and syncing writes SHARED rules that every
// organisation sees under Custom Patterns → Common Feature.
//
// There is deliberately no per-feature switch on this page. Turning a shared
// rule off would write enabled:false to it, and for a shared rule the per-org
// switch writes to Organization.disabledPatterns rather than that field — so a
// globally-disabled rule could never be switched back on from inside an
// organisation. Organisations use the Custom Patterns toggle, which is safe.
export default function CommonFeatures() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const isSuper = !!user?.isSuperAdmin;

  const [cfg, setCfg] = useState(null);
  const [endpointUrl, setEndpointUrl] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [editKey, setEditKey] = useState(false);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(10);
  const [list, setList] = useState({ rows: [], total: 0, filtered: 0 });
  const [listing, setListing] = useState(true);
  const [rowBusy, setRowBusy] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState("");

  // Read by the poller below, which must not close over stale values.
  const cfgRef = useRef(null);
  const busyRef = useRef("");
  cfgRef.current = cfg;
  busyRef.current = busy;

  const load = (c) => {
    setCfg(c);
    setEndpointUrl(c.endpointUrl || "");
    setSecretKey("");
    setEditKey(!c.hasKey);
  };

  useEffect(() => {
    if (!isSuper) return;
    api.get("/common-features").then(load).catch(() => setCfg({}));
  }, [isSuper]);

  useEffect(() => { const t = setTimeout(() => setDebouncedQ(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage((p) => (p === 1 ? p : 1)); }, [debouncedQ, pageSize]);

  // Server-side paging: only the current page is fetched, so the catalogue stays
  // fast however many features the endpoint publishes.
  const loadList = useCallback(() => {
    if (!isSuper) return;
    setListing(true);
    return api
      .get("/common-features/features" + qs({ page, pageSize, q: debouncedQ }))
      .then((res) => {
        setList({ rows: res.rows || [], total: res.total || 0, filtered: res.filtered ?? 0 });
        const tp = Math.max(1, Math.ceil((res.filtered ?? 0) / pageSize));
        if (page > tp) setPage(tp);
      })
      .catch(() => setList({ rows: [], total: 0, filtered: 0 }))
      .finally(() => setListing(false));
  }, [isSuper, page, pageSize, debouncedQ]);
  useEffect(() => { loadList(); }, [loadList]);

  // Keep the page current on its own, so nobody has to reload to see what the
  // hourly sync did.
  //
  // Only the small summary is polled; the catalogue list is re-fetched solely
  // when `lastSyncAt` actually moves, which is at most once an hour. It calls
  // setCfg directly and NEVER load() — load() resets the endpoint and key
  // boxes, so polling through it would wipe whatever is being typed.
  useEffect(() => {
    if (!isSuper) return;
    let stop = false;

    const tick = async () => {
      // Nothing worth doing in a hidden tab, and never while a manual action is
      // mid-flight — that has its own refresh and would be clobbered.
      if (document.hidden || busyRef.current) return;
      try {
        const next = await api.get("/common-features");
        if (stop) return;
        const moved = String(cfgRef.current?.lastSyncAt) !== String(next.lastSyncAt);
        setCfg(next);
        if (moved) loadList();
      } catch { /* keep polling — a blip should not stop the page updating */ }
    };

    const id = setInterval(tick, 60000);
    // Coming back to the tab is the moment the numbers are most likely stale.
    const onVisible = () => { if (!document.hidden) tick(); };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stop = true;
      clearInterval(id);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isSuper, loadList]);

  if (!isSuper) {
    return (
      <div>
        <PageHeader title="Common Features" subtitle="Platform feature catalogue." />
        <Card>
          <p className="text-dim text-sm">
            This page is for super admins. Your organisation's features are on the <b>Custom Patterns</b> page,
            under the <b>Common Feature</b> category.
          </p>
        </Card>
      </div>
    );
  }
  if (!cfg) return <Spinner />;

  const run = async (kind, fn) => {
    setBusy(kind); setMsg(null);
    try {
      const r = await fn();
      setMsg({ ok: true, text: r.message || "Saved." });
      load(await api.get("/common-features"));
      await loadList();
    } catch (e) {
      setMsg({ ok: false, text: e.data?.message || e.data?.error || e.message });
    } finally { setBusy(""); }
  };

  const save = (extra = {}) => run("save", () =>
    api.put("/common-features", { endpointUrl, ...(secretKey ? { secretKey } : {}), ...extra })
      .then(() => ({ message: "Connection saved." })));
  const test = () => run("test", () => api.post("/common-features/test"));
  const sync = () => run("sync", () => api.post("/common-features/sync"));

  const configured = !!cfg.endpointUrl;
  const orgCount = cfg.orgCount ?? 0;
  const rows = list.rows;
  const filtered = list.filtered;
  const totalPages = Math.max(1, Math.ceil(filtered / pageSize));
  const start = filtered === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filtered);
  let sPg = Math.max(1, page - 2); let ePg = Math.min(totalPages, sPg + 4); sPg = Math.max(1, ePg - 4);
  const pageNums = Array.from({ length: ePg - sPg + 1 }, (_, i) => sPg + i);
  const pgBtn = "w-9 h-9 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40 disabled:hover:text-muted text-sm";

  // The platform kill switch. Turning a feature off here stops it running for
  // every organisation at once; turning it back on restores each organisation's
  // own choice, because those live on Organization.disabledPatterns and are
  // never touched by this.
  const setFeatureEnabled = async (f, next) => {
    if (!next) {
      const ok = await confirm({
        title: `Disable "${f.name}" everywhere?`,
        message: "It will stop running in every organisation's scans immediately. Each organisation's own on/off choice is remembered and comes back if you re-enable it.",
        confirmText: "Disable everywhere",
        danger: true,
      });
      if (!ok) return;
    }
    setRowBusy(f._id);
    try {
      await api.patch(`/common-features/features/${f._id}`, { enabled: next });
      toast.success(next ? `"${f.name}" enabled for all organisations` : `"${f.name}" disabled everywhere`);
      await loadList();
      setCfg(await api.get("/common-features"));
    } catch (e) {
      toast.error(e.data?.error || e.message);
    } finally { setRowBusy(""); }
  };
  const counts = cfg.lastSyncCounts || {};
  const syncedAt = when(cfg.lastSyncAt);
  const failed = cfg.lastSyncStatus === "failed";

  return (
    <div>
      <PageHeader
        title="Common Features"
        subtitle="One catalogue for the whole platform. Every organisation chooses which features it runs."
        actions={
          configured && (
            <>
              <button className="btn-ghost" onClick={test} disabled={!!busy}>
                {busy === "test" ? <Spinner /> : "Test"}
              </button>
              <button className="btn-primary" onClick={sync} disabled={!!busy}>
                {busy === "sync" ? <Spinner /> : "Sync now"}
              </button>
            </>
          )
        }
      />

      {/* ---------- status strip ---------- */}
      {configured && (
        <div className="card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 mb-4 overflow-hidden">
          {/* The table lists live rules only, so the tile counts the same thing.
              Retired rules are still stored and still counted by featureTotal —
              the note mentions them so the number is never a silent omission. */}
          <Stat
            label="Features"
            note={
              !cfg.featureTotal ? "nothing synced yet"
                : cfg.featureTotal === cfg.liveCount ? "shared with every organisation"
                : `shared with every organisation · ${cfg.featureTotal - (cfg.liveCount ?? 0)} retired, not listed`
            }>
            <span className="text-[21px] font-semibold text-ink leading-tight tabular-nums">{cfg.liveCount ?? 0}</span>
          </Stat>
          <Stat label="Organisations" note="all see the catalogue">
            <span className="text-[21px] font-semibold text-ink leading-tight tabular-nums">{orgCount}</span>
          </Stat>
          <Stat
            label="Last sync"
            note={
              // The catalogue syncs itself hourly while it is active, so say so
              // here — otherwise the page reads as though nothing happens until
              // somebody presses the button.
              syncedAt && !failed
                ? `${counts.created || 0} added · ${counts.updated || 0} updated · ${counts.retired || 0} retired`
                : failed
                  ? "automatic retry in an hour · the previous catalogue is still live"
                  : "not synced yet"
            }
          >
            <span className={`text-[15px] font-semibold leading-tight pt-1 ${failed ? "text-danger" : "text-ink"}`}>
              {failed ? "Failed" : syncedAt || "—"}
            </span>
          </Stat>
          <Stat
            label="Catalogue"
            // The switch now controls two things, so it says both: pausing it
            // stops the hourly sync as well as the rules.
            note={cfg.enabled ? "syncs hourly · rules run in every scan" : "no automatic sync while paused"}
            last
          >
            <span className="flex items-center gap-2 pt-1">
              <Switch on={!!cfg.enabled} onChange={() => save({ enabled: !cfg.enabled })}
                title={cfg.enabled ? "Deactivate catalogue" : "Activate catalogue"} />
              <span className={`text-[13.5px] font-semibold ${cfg.enabled ? "text-ok" : "text-muted"}`}>
                {cfg.enabled ? "Active" : "Paused"}
              </span>
            </span>
          </Stat>
        </div>
      )}

      {msg && (
        <div className={`flex items-start gap-2.5 rounded-xl px-4 py-3 mb-4 text-sm border ${
          msg.ok ? "text-ok border-ok/30 bg-ok/10" : "text-danger border-danger/30 bg-danger/10"}`}>
          <Icon name={msg.ok ? "check" : "alert"} className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="min-w-0">{msg.text}</span>
        </div>
      )}

      {/* ---------- not configured yet ---------- */}
      {!configured ? (
        <Card className="max-w-xl">
          <div className="flex flex-col items-center text-center gap-2 py-8">
            <span className="w-10 h-10 rounded-full border-2 border-dashed border-line2" />
            <p className="text-sm font-semibold text-ink mt-1">No catalogue connected</p>
            <p className="text-xs text-muted max-w-[34ch]">
              Add your feature endpoint and its key below, then sync. Every organisation picks up the features
              automatically.
            </p>
          </div>
          <Connection
            {...{ endpointUrl, setEndpointUrl, secretKey, setSecretKey, editKey, setEditKey, cfg, save, busy }}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">

          {/* ---------- catalogue ---------- */}
          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3 border-b border-line">
              <h3 className="text-sm font-semibold text-ink">Catalogue</h3>
              <div className="flex items-center gap-3">
                <input
                  className="input py-1.5 text-xs w-48"
                  placeholder="Search features…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                <span className="text-[11.5px] text-muted whitespace-nowrap">{list.total} shared</span>
              </div>
            </div>

            {listing && !rows.length ? (
              <div className="px-[18px] py-10 text-center"><Spinner /></div>
            ) : !rows.length ? (
              <div className="px-[18px] py-10 text-center">
                <p className="text-sm text-dim">{debouncedQ ? `No feature matches “${debouncedQ}”.` : "Nothing synced yet."}</p>
                {!debouncedQ && <p className="text-xs text-muted mt-1">Press <b>Sync now</b> to pull the catalogue, or wait for the hourly sync.</p>}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px] min-w-[680px]">
                  <thead>
                    <tr className="bg-surface2 border-b border-line">
                      {["Feature", "Marker", "Adoption", "Status", "Actions"].map((h) => (
                        <th key={h} className="text-left text-[9.5px] font-bold tracking-[.09em] uppercase text-muted px-[18px] py-2 whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((f) => {
                      const off = !f.enabled;
                      const pct = orgCount ? Math.round((f.adoption / orgCount) * 100) : 0;
                      return (
                        <tr key={f._id} className={`border-b border-line last:border-b-0 ${f.retired ? "opacity-60" : ""}`}>
                          <td className="px-[18px] py-2.5">
                            <span className={`text-[13px] font-medium ${off ? "text-muted" : "text-ink"}`}>{f.name}</span>
                          </td>
                          <td className="px-[18px] py-2.5">
                            <span className="font-mono text-[10.5px] text-muted break-all">{f.pattern}</span>
                          </td>
                          <td className="px-[18px] py-2.5">
                            {f.retired || off ? (
                              <span className="text-[11.5px] text-muted">—</span>
                            ) : (
                              <span className="flex items-center gap-2">
                                <span className="w-[52px] h-[5px] rounded-full bg-line overflow-hidden shrink-0">
                                  <span className={`block h-full rounded-full ${pct === 100 ? "bg-ok" : "bg-warn"}`} style={{ width: `${pct}%` }} />
                                </span>
                                <span className="text-[11.5px] text-muted tabular-nums whitespace-nowrap">{f.adoption} of {orgCount}</span>
                              </span>
                            )}
                          </td>
                          <td className="px-[18px] py-2.5">
                            {f.retired ? <Badge tone="slate">Retired</Badge>
                              : off ? <Badge tone="red" dot>Hidden everywhere</Badge>
                              : <Badge tone="green" dot>Live</Badge>}
                          </td>
                          <td className="px-[18px] py-2.5">
                            {f.retired ? (
                              <span className="text-[11.5px] text-muted">—</span>
                            ) : rowBusy === f._id ? (
                              <Spinner />
                            ) : (
                              <button onClick={() => setFeatureEnabled(f, off)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium"
                                title={off ? "Enable for all organisations" : "Disable across all organisations"}>
                                <span className={`w-8 h-4 rounded-full relative transition ${off ? "bg-line2" : "bg-brand"}`}>
                                  <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${off ? "left-0.5" : "right-0.5"}`} />
                                </span>
                                <span className={off ? "text-muted" : "text-ink"}>{off ? "Disabled" : "Enabled"}</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {filtered > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3 border-t border-line">
                <div className="text-xs text-muted">
                  Showing <b className="text-ink">{start.toLocaleString()}–{end.toLocaleString()}</b> of{" "}
                  <b className="text-ink">{filtered.toLocaleString()}</b> features
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <button disabled={page === 1} onClick={() => setPage(1)} className={pgBtn} title="First">«</button>
                    <button disabled={page === 1} onClick={() => setPage(page - 1)} className={pgBtn} title="Previous">‹</button>
                    {pageNums.map((n) => (
                      <button key={n} onClick={() => setPage(n)}
                        className={`min-w-9 h-9 px-2 grid place-items-center rounded-lg border text-sm font-medium ${n === page ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>
                        {n}
                      </button>
                    ))}
                    <button disabled={page === totalPages} onClick={() => setPage(page + 1)} className={pgBtn} title="Next">›</button>
                    <button disabled={page === totalPages} onClick={() => setPage(totalPages)} className={pgBtn} title="Last">»</button>
                  </div>
                )}
              </div>
            )}

            <p className="text-[11.5px] text-muted leading-relaxed px-[18px] py-3 border-t border-line">
              <b className="text-ink font-semibold">Adoption</b> is how many organisations have this feature switched
              on — they choose that on their own Custom Patterns page. Disabling a feature here hides it across
              every organisation at once, and only a super admin can undo it. Each organisation's own choice is
              remembered and returns when you re-enable the feature.
            </p>
          </div>

          {/* ---------- side column ---------- */}
          <div className="flex flex-col gap-4">
            <div className="card">
              <div className="flex items-center justify-between gap-3 px-[18px] py-3 border-b border-line">
                <h3 className="text-sm font-semibold text-ink">Connection</h3>
                {cfg.lastSyncStatus !== "untested" && (
                  <Badge tone={failed ? "red" : "green"}>{failed ? "Failed" : "Verified"}</Badge>
                )}
              </div>
              <div className="card-pad">
                <Connection
                  {...{ endpointUrl, setEndpointUrl, secretKey, setSecretKey, editKey, setEditKey, cfg, save, busy }}
                />
              </div>
            </div>

            <div className="card">
              <div className="px-[18px] py-3 border-b border-line">
                <h3 className="text-sm font-semibold text-ink">Marker format</h3>
              </div>
              <div className="card-pad">
                <pre className="bg-surface2 border border-line rounded-lg px-3 py-2.5 text-[11px] font-mono text-dim overflow-x-auto">
{`/* featureos:audit-log@
export function writeAuditEntry(e) {`}
                </pre>
                <p className="text-[11.5px] text-muted mt-2.5 leading-relaxed">
                  The marker must sit in a comment — <code>//</code>, <code>/* */</code>, <code>#</code> or{" "}
                  <code>&lt;!-- --&gt;</code>. It ends at the <code>@</code>; anything after that is ignored.
                </p>
                <pre className="bg-surface2 border border-line rounded-lg px-3 py-2.5 text-[11px] font-mono text-dim overflow-x-auto mt-3">
{`.featureos/templates.json
{ "marker": "featureos:audit-log@" }`}
                </pre>
                <p className="text-[11.5px] text-muted mt-2.5 leading-relaxed">
                  <b className="text-ink font-semibold">Or in a manifest.</b> Any JSON file inside a <code>.featureos</code> folder that
                  declares the marker under <code>"marker"</code> — one object, or a list of them — marks the feature Exists as
                  well. Either source is enough.
                </p>
              </div>
            </div>

            <div className="card">
              <div className="px-[18px] py-3 border-b border-line">
                <h3 className="text-sm font-semibold text-ink">Security</h3>
              </div>
              <div className="card-pad">
                <p className="text-[11.5px] text-muted leading-relaxed">
                  Platform-level and super-admin only — never visible to an organisation user. The key is encrypted at
                  rest and never sent back to the browser. The endpoint must be <b className="text-ink font-semibold">https</b>{" "}
                  and publicly reachable; private and loopback addresses are refused.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* The connection form, shared by the empty state and the side column so the two
   can never drift apart. */
function Connection({ endpointUrl, setEndpointUrl, secretKey, setSecretKey, editKey, setEditKey, cfg, save, busy }) {
  return (
    <div className="flex flex-col gap-3">
      <Field label="Endpoint URL">
        <input className="input font-mono text-[11.5px]" value={endpointUrl}
          onChange={(e) => setEndpointUrl(e.target.value)}
          placeholder="https://api.example.com/v1/features" />
      </Field>

      <Field label="Secret key">
        {cfg.hasKey && !editKey ? (
          <div className="flex items-center gap-2">
            <span className="input font-mono text-[11.5px] text-muted flex-1">•••••••••••••••• (unchanged)</span>
            <button type="button" className="text-xs font-semibold text-brand shrink-0" onClick={() => setEditKey(true)}>
              Replace
            </button>
          </div>
        ) : (
          <input className="input font-mono text-[11.5px]" type="password" value={secretKey}
            onChange={(e) => setSecretKey(e.target.value)}
            placeholder="Paste the token only — no “Bearer”" />
        )}
      </Field>

      <div className="flex items-center gap-3 pt-1">
        <button className="btn-primary" onClick={() => save()} disabled={!!busy}>
          {busy === "save" ? <Spinner /> : "Save connection"}
        </button>
        {cfg.hasKey && editKey && (
          <button className="text-xs font-semibold text-muted" onClick={() => { setEditKey(false); setSecretKey(""); }}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
