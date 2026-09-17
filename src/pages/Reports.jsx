import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, qs, downloadFile } from "../api.js";
import { useAuth } from "../auth.jsx";
import { PageHeader, Spinner, useToast, Menu, MenuItem, MenuLabel, Modal, Field, ErrorText, inputCls } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import FilterSelect from "../components/FilterSelect.jsx";
import { useOrgFilter, orgFilterOptions } from "../components/orgColumn.jsx";
import ReportSchedulesModal from "../components/ReportSchedulesModal.jsx";

// Reports — the chips of Scan Detail laid out as a report: a status row, a
// severity row, one chart, and the repositories, each opening its groups on
// Similar Bugs Groups. Nothing else.
//
// Every number comes from GET /reports/overview (services/reportSummary.js),
// which annotates each repository's latest scan with the same code as the
// Scan Detail and Similar Bugs Groups chips, tenant-scoped by the server and
// narrowed to the caller's projects (and the project picked here). The page
// polls it while visible, so the figures are live; exports and the emailed
// report read the same summary, so they never disagree with the screen.

const RANGES = [
  { key: "today", label: "Today" }, { key: "week", label: "Week" }, { key: "month", label: "Month" },
  { key: "quarter", label: "Quarter" }, { key: "year", label: "Year" },
];
const REFRESH_MS = 60000; // live figures: refetch every minute while the page is visible
const STALE_DAYS = 30;

// The two tile rows, in the chips' order and colours. A rise in what was
// fixed, set aside or implemented is good; a rise in anything else is not.
const STATUS_TILES = [
  { key: "all", label: "All findings", dot: "bg-brand", all: true },
  { key: "open", label: "Open", dot: "bg-brand" },
  { key: "resolved", label: "Resolved", dot: "bg-ok", goodWhenUp: true },
  { key: "ignored", label: "Ignored", dot: "bg-muted", goodWhenUp: true },
  { key: "skipped", label: "Skipped", dot: "bg-warn", goodWhenUp: true },
  { key: "implemented", label: "Implemented", dot: "bg-ok", goodWhenUp: true },
];
const SEVERITY_TILES = [
  { key: "critical", label: "Critical", dot: "bg-danger" },
  { key: "risk", label: "Security Risk", dot: "bg-danger" },
  { key: "major", label: "Major", dot: "bg-warn" },
  { key: "minor", label: "Minor", dot: "bg-ok" },
  { key: "feature", label: "Common Features", dot: "bg-brand" },
];
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString());
const dayShort = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "2-digit", month: "short" });
const dateTime = (iso) => new Date(iso).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const daysAgo = (iso) => Math.round((Date.now() - new Date(iso)) / 86400000);

/** ▲ / ▼ against the end of the period before, coloured by whether the direction is good. */
function Delta({ value, goodWhenUp = false }) {
  if (value == null) return null;
  if (value === 0) return <span className="text-[11.5px] font-bold text-muted">= no change</span>;
  const up = value > 0;
  const good = goodWhenUp ? up : !up;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-muted">
      <b className={good ? "text-ok" : "text-danger"}>{up ? "▲" : "▼"} {fmt(Math.abs(value))}</b> vs period before
    </span>
  );
}

/** One tile: label, figure, and the change (or a fixed sub-line). Opens Similar Bugs Groups on the same project and the tile's chip. */
function Tile({ label, dot, value, delta, goodWhenUp, sub, all, to }) {
  return (
    <Link to={to} className={`flex flex-col gap-1.5 p-4 rounded-2xl border transition hover:-translate-y-px hover:shadow-pop ${all ? "bg-brand/10 border-brand/20" : "bg-surface2/70 border-line hover:border-line2"}`}>
      <span className={`flex items-center gap-2 text-[12.5px] font-bold ${all ? "text-brand" : "text-dim"}`}><span className={`w-2 h-2 rounded-full ${dot}`} />{label}</span>
      <span className="text-[28px] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-ink">{fmt(value)}</span>
      <span className="min-h-[16px] text-[11.5px] font-semibold text-muted">{sub ?? <Delta value={delta} goodWhenUp={goodWhenUp} />}</span>
    </Link>
  );
}

/** Open findings at the end of each day, this period (solid) against the one before (dashed). */
function TrendChart({ current = [], previous = [] }) {
  const [hover, setHover] = useState(null);
  const W = 700, H = 210, L = 48, R = 12, T = 18, B = 26;
  const vals = [...current, ...previous].map((p) => p.open).filter((v) => v != null);
  if (!vals.length) return <p className="text-sm text-muted py-10 text-center">No completed scans in this period yet.</p>;
  const max = Math.max(...vals), min = Math.min(...vals);
  const pad = Math.max(1, (max - min) * 0.15);
  const lo = Math.max(0, min - pad), hi = max + pad;
  const n = current.length;
  const x = (i, len) => (len <= 1 ? L : L + (i * (W - L - R)) / (len - 1));
  const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  // A day with no scan yet breaks the line rather than drawing a false zero.
  const line = (pts) => pts.map((p, i) => (p.open == null ? "" : `${i === 0 || pts[i - 1].open == null ? "M" : "L"}${x(i, pts.length).toFixed(1)},${y(p.open).toFixed(1)}`)).join(" ");
  const drawn = current.map((p, i) => ({ ...p, i })).filter((p) => p.open != null);
  const area = drawn.length > 1
    ? `${drawn.map((p, k) => `${k ? "L" : "M"}${x(p.i, n).toFixed(1)},${y(p.open).toFixed(1)}`).join(" ")} L${x(drawn[drawn.length - 1].i, n).toFixed(1)},${H - B} L${x(drawn[0].i, n).toFixed(1)},${H - B} Z`
    : "";
  const focus = hover != null && current[hover]?.open != null ? hover : (drawn.length ? drawn[drawn.length - 1].i : -1);
  const slot = (W - L - R) / Math.max(1, n - 1);
  const ticks = [hi, (hi + lo) / 2, lo];
  return (
    <div className="h-[210px]">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full overflow-visible" onMouseLeave={() => setHover(null)}>
        {ticks.map((v, i) => {
          const yy = T + (i * (H - T - B)) / 2;
          return <g key={i}><line x1={L} x2={W - R} y1={yy} y2={yy} stroke="currentColor" strokeOpacity=".08" /><text x="0" y={yy + 4} className="fill-muted" fontSize="11" fontWeight="600">{fmt(Math.round(v))}</text></g>;
        })}
        <defs><linearGradient id="rg-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(var(--c-accent))" stopOpacity=".26" /><stop offset="1" stopColor="rgb(var(--c-accent))" stopOpacity="0" /></linearGradient></defs>
        {previous.length > 1 && <path d={line(previous)} fill="none" stroke="rgb(var(--c-line2))" strokeWidth="2" strokeDasharray="5 5" />}
        {area && <path d={area} fill="url(#rg-area)" />}
        <path d={line(current)} fill="none" stroke="rgb(var(--c-accent))" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {current.map((p, i) => (
          <g key={p.date}>
            <rect x={x(i, n) - slot / 2} y={T} width={slot} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
            {p.open != null && (i === focus
              ? <circle cx={x(i, n)} cy={y(p.open)} r="5" fill="rgb(var(--c-accent))" stroke="rgb(var(--c-surface))" strokeWidth="2" />
              : n <= 31 && <circle cx={x(i, n)} cy={y(p.open)} r="3" fill="rgb(var(--c-accent))" />)}
          </g>
        ))}
        {n <= 14
          ? current.map((p, i) => <text key={p.date} x={x(i, n)} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="fill-muted" fontSize="11" fontWeight="600">{dayShort(p.date)}</text>)
          : <><text x={L} y={H - 6} className="fill-muted" fontSize="11" fontWeight="600">{dayShort(current[0].date)}</text><text x={W - R} y={H - 6} textAnchor="end" className="fill-muted" fontSize="11" fontWeight="600">{dayShort(current[n - 1].date)}</text></>}
        {focus >= 0 && (() => {
          const p = current[focus];
          const px = Math.min(W - R - 66, Math.max(L + 66, x(focus, n)));
          const ty = Math.max(0, y(p.open) - 34);
          return <g><rect x={px - 66} y={ty} width="132" height="22" rx="6" fill="rgb(var(--c-ink))" /><text x={px} y={ty + 15} textAnchor="middle" fontSize="11" fontWeight="700" fill="rgb(var(--c-surface))">{fmt(p.open)} open · {dayShort(p.date)}</text></g>;
        })()}
      </svg>
    </div>
  );
}

const Section = ({ title, right, children }) => (
  <section className="card rounded-2xl p-5 sm:p-6">
    <h3 className="flex items-center justify-between gap-3 text-[15px] font-extrabold tracking-[-0.01em] text-ink mb-3.5">{title}{right}</h3>
    {children}
  </section>
);
const Eyebrow = ({ children }) => <p className="text-[11px] font-extrabold tracking-[.1em] uppercase text-muted mb-2.5">{children}</p>;
const Cell = ({ label, children, className = "" }) => (
  <div className={`flex flex-col ${className}`}>
    <span className="text-[10.5px] text-muted font-extrabold tracking-[.06em] uppercase">{label}</span>
    {children}
  </div>
);

export default function Reports() {
  const toast = useToast();
  const { user } = useAuth();
  const { isSuper, organizations, org, setOrg, showOrg, orgParam } = useOrgFilter();
  // The emailed report's "Open Reports" button links here with the period
  // and project it was sent for; both are read once, on load.
  const [search] = useSearchParams();
  const [range, setRange] = useState(RANGES.some((r) => r.key === search.get("range")) ? search.get("range") : "week");
  const [project, setProject] = useState(search.get("project") || "");
  const [projects, setProjects] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);
  const [recipients, setRecipients] = useState(""); // other people, comma-separated
  const [sendMe, setSendMe] = useState(true); // a copy to the signed-in address
  const [sending, setSending] = useState(false);
  const [emailErr, setEmailErr] = useState("");
  const reqId = useRef(0);

  // Projects for the scope dropdown — the server returns only the ones the
  // caller may see. A project chosen in another organisation means nothing,
  // so the pick resets with the organisation, and a project from the URL
  // that is not in the list is dropped.
  const prevOrg = useRef(orgParam);
  useEffect(() => {
    if (prevOrg.current !== orgParam) { prevOrg.current = orgParam; setProject(""); }
    api.get("/projects" + qs({ organization: orgParam }))
      .then((r) => { const list = r?.rows || r || []; setProjects(list); setProject((cur) => (cur && !list.some((p) => p._id === cur) ? "" : cur)); })
      .catch(() => setProjects([]));
  }, [orgParam]);
  const projectOptions = useMemo(
    () => [{ value: "", label: "All projects" }, ...projects.map((p) => ({ value: p._id, label: p.name }))],
    [projects]
  );
  const scopeQs = useCallback((extra = {}) => qs({ organization: orgParam, range, project: project || undefined, ...extra }), [orgParam, range, project]);

  // Live figures. A change of scope shows the spinner; a refresh (timer, tab
  // focus, the menu) is quiet, and a late response from an
  // older scope is dropped.
  const load = useCallback(async (quiet = false) => {
    const id = ++reqId.current;
    if (!quiet) setData(null); else setRefreshing(true);
    setError("");
    try {
      const s = await api.get("/reports/overview" + scopeQs());
      if (id !== reqId.current) return;
      setData(s); setUpdatedAt(new Date());
    } catch (e) { if (id === reqId.current) setError(e.message || "Could not load the report."); }
    finally { if (id === reqId.current) setRefreshing(false); }
  }, [scopeQs]);
  useEffect(() => { load(false); }, [load]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === "visible") load(true); };
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); };
  }, [load]);

  const exportAs = async (format) => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadFile("/reports/export" + scopeQs({ format }), `repoguard-report-${stamp}.${format}`);
      toast.success(`Exported as ${format.toUpperCase()}`);
    } catch (e) { toast.error("Export failed", e.message); }
  };
  const openEmail = () => { setEmailErr(""); setSendMe(true); setEmailOpen(true); };
  const myEmail = user?.email || "";
  const others = recipients.split(/[\s,;]+/).filter(Boolean);
  const recipientCount = others.length + (sendMe && myEmail ? 1 : 0);
  const sendEmail = async () => {
    setEmailErr("");
    if (!recipientCount) { setEmailErr("Add at least one recipient — yourself or another address."); return; }
    setSending(true);
    try {
      const r = await api.post("/reports/email" + scopeQs(), { recipients: [sendMe ? myEmail : "", ...others].filter(Boolean).join(", ") });
      setEmailOpen(false); setRecipients("");
      toast.success("Report emailed", `Sent to ${r.sent} recipient(s) with the PDF attached.`);
    } catch (e) { setEmailErr(e.message); } finally { setSending(false); }
  };

  const s = data;
  const scopeName = s?.scope?.project ? s.scope.project.name : "All projects";
  // Similar Bugs Groups on this report's project (that page reads ?project=,
  // ?status= and ?level= on mount), so a project's report never opens on
  // other projects' repositories.
  const groupsLink = (extra = {}) => "/issue-groups" + qs({ project: project || undefined, ...extra });

  return (
    <div className="font-display">
      <PageHeader title="Reports" subtitle="Your repositories at a glance — the same figures as the scan chips, live."
        actions={<>
          {isSuper && <FilterSelect icon="globe" value={org} onChange={setOrg} options={orgFilterOptions(organizations)} />}
          <FilterSelect icon="projects" value={project} onChange={setProject} options={projectOptions} width="min-w-[190px]" />
          <button className="btn-ghost" onClick={openEmail}><Icon name="mail" className="w-4 h-4" /> Email report</button>
          <div className="inline-flex bg-surface border border-line rounded-xl p-0.5 shadow-pop">
            {RANGES.map((r) => (
              <button key={r.key} onClick={() => setRange(r.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${range === r.key ? "bg-ink text-surface" : "text-dim hover:text-ink"}`}>{r.label}</button>
            ))}
          </div>
          <Menu trigger={<button className="btn-primary"><Icon name="download" className="w-4 h-4" /> Export <Icon name="chevronDown" className="w-3.5 h-3.5" /></button>}>
            <MenuLabel>Export as</MenuLabel>
            <MenuItem onClick={() => exportAs("pdf")}><Icon name="printer" className="w-4 h-4" /> PDF document</MenuItem>
            <MenuItem onClick={() => exportAs("xlsx")}><Icon name="reports" className="w-4 h-4" /> Excel (.xlsx)</MenuItem>
            <MenuItem onClick={() => exportAs("csv")}><Icon name="braces" className="w-4 h-4" /> CSV</MenuItem>
          </Menu>
          <Menu trigger={<button className="btn-ghost" title="More" aria-label="More actions"><Icon name="more" className="w-4 h-4" /></button>}>
            <MenuItem onClick={() => setSchedOpen(true)}><Icon name="schedule" className="w-4 h-4" /> Schedules</MenuItem>
            <MenuItem onClick={() => load(true)}><Icon name="refresh" className="w-4 h-4" /> Refresh now</MenuItem>
          </Menu>
        </>} />

      {/* scope line + live indicator */}
      <div className="flex items-center justify-between gap-3 flex-wrap -mt-3 mb-5 text-xs text-muted">
        <span className="flex items-center gap-2 flex-wrap">
          <Icon name="calendar" className="w-3.5 h-3.5" />
          {s ? <>{dayShort(s.range.from)} – {dayShort(s.range.to)} · compared with {dayShort(s.range.prevFrom)} – {dayShort(s.range.prevTo)}</> : "Loading…"}
          {s && <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand/10 text-brand font-bold">{scopeName} · {fmt(s.scope.repositories)} repositor{s.scope.repositories === 1 ? "y" : "ies"}</span>}
        </span>
        <span className="inline-flex items-center gap-2 font-semibold" title="Figures refresh every minute while this page is open.">
          <span className={`w-2 h-2 rounded-full ${refreshing ? "bg-warn animate-pulse" : "bg-ok"}`} />
          {updatedAt ? `Live · updated ${updatedAt.toLocaleTimeString()}` : "Live"}
        </span>
      </div>

      {error && <p className="text-sm text-danger mb-4">{error}</p>}
      {!s && !error && <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>}

      {s && (
        <div className="flex flex-col gap-6">
          <div>
            <Eyebrow>Status</Eyebrow>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
              {STATUS_TILES.map((t) => <Tile key={t.key} {...t} to={groupsLink(t.all ? {} : { status: t.key })} value={s.status[t.key].value} delta={s.status[t.key].delta} />)}
            </div>
          </div>
          <div>
            <Eyebrow>Severity</Eyebrow>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
              {SEVERITY_TILES.map((t) => (
                <Tile key={t.key} {...t} to={groupsLink(t.key === "feature" ? {} : { level: t.key })} value={s.severity[t.key].value} delta={s.severity[t.key].delta}
                  sub={t.key === "feature" ? `${fmt(s.severity.feature.implemented)} implemented` : undefined} />
              ))}
            </div>
          </div>

          <Section title="Open findings over time"
            right={<span className="flex gap-4 text-[12px] font-semibold text-dim"><span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-[3px] rounded bg-brand" />this period</span><span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-[3px] rounded bg-line2" />period before</span></span>}>
            <TrendChart current={s.series.current} previous={s.series.previous} />
            <p className="text-[12px] text-muted mt-3">Open findings across the repositories at the end of each day, against the same days of the period before. Hover a point for the day.</p>
          </Section>

          <Section title="Repositories" right={<Link to={groupsLink()} className="text-[12px] font-bold text-brand hover:underline">Similar Bugs Groups →</Link>}>
            {s.repositories.length === 0 ? (
              <p className="text-sm text-muted py-6 text-center">No repositories in scope.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {s.repositories.map((r) => (
                  <div key={r._id} className="grid grid-cols-[1fr_auto_auto] md:grid-cols-[1.6fr_.8fr_.8fr_1.1fr_1.3fr_auto] items-center gap-4 px-4 py-3 rounded-2xl border border-line bg-surface2/70 transition hover:border-line2 hover:-translate-y-px hover:shadow-pop">
                    <div className="min-w-0">
                      <div className="font-extrabold text-[14px] text-ink truncate">{r.name}</div>
                      <div className="text-[12px] text-muted font-semibold truncate">{r.project?.name || "Unassigned"}{showOrg && r.organization ? ` · ${r.organization.name}` : ""}</div>
                    </div>
                    <Cell label="Open"><span className="text-[16px] font-extrabold tabular-nums text-ink">{fmt(r.open)}</span></Cell>
                    <Cell label="Critical" className="hidden md:flex"><span className={`text-[16px] font-extrabold tabular-nums ${r.critical ? "text-danger" : "text-ink"}`}>{fmt(r.critical)}</span></Cell>
                    <Cell label="Common Features" className="hidden md:flex"><span className="text-[16px] font-extrabold tabular-nums text-ink">{r.features == null ? "—" : `${fmt(r.features)} / ${fmt(r.featuresTotal)}`}</span></Cell>
                    <Cell label="Last scan" className="hidden md:flex">
                      <span className="text-[13px] font-semibold text-ink">
                        {r.neverScanned ? <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-danger/10 text-danger">never scanned</span>
                          : r.stale ? <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-warn/10 text-warn">{fmt(daysAgo(r.lastScanAt))} days ago</span>
                          : dateTime(r.lastScanAt)}
                      </span>
                    </Cell>
                    {/* the repository's groups on Similar Bugs Groups (that page reads ?repository= on mount) */}
                    <Link to={`/issue-groups?repository=${r._id}`} className="btn-ghost !py-1.5 !px-3.5 text-[12.5px] font-extrabold whitespace-nowrap" title={`${r.name} on Similar Bugs Groups`}>
                      <Icon name="columns" className="w-3.5 h-3.5" /> Similar Bugs Groups <Icon name="chevronRight" className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[12px] text-muted mt-3">Most open findings first; unscanned repositories last. A repository is stale after {STALE_DAYS} days without a scan.</p>
          </Section>
        </div>
      )}

      {/* Email report modal: a copy to the signed-in address, other people comma-separated, or both */}
      <Modal open={emailOpen} onClose={() => setEmailOpen(false)} title="Email this report"
        footer={<>
          <span className={`mr-auto inline-flex items-center gap-2 text-xs font-bold ${recipientCount ? "text-dim" : "text-warn"}`}>
            <span className={`w-2 h-2 rounded-full ${recipientCount ? "bg-ok" : "bg-warn"}`} />
            {recipientCount ? `Sending to ${recipientCount} recipient${recipientCount === 1 ? "" : "s"}` : "Add at least one recipient"}
          </span>
          <button className="btn-ghost" onClick={() => setEmailOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={sendEmail} disabled={sending || !recipientCount}>{sending ? <Spinner /> : <><Icon name="send" className="w-4 h-4" /> Send with PDF</>}</button>
        </>}>
        <p className="text-sm text-dim mb-4">Sends the <b className="text-ink">{s?.range?.label || "current"}</b> report for <b className="text-ink">{scopeName}</b> to the people below, with the PDF attached.</p>
        {myEmail && (
          <label className={`flex items-center gap-3 px-3.5 py-3 mb-4 rounded-xl border cursor-pointer transition ${sendMe ? "border-brand bg-brand/10" : "border-line bg-surface2 hover:border-line2"}`}>
            <input type="checkbox" className="w-4 h-4 accent-brand" checked={sendMe} onChange={(e) => setSendMe(e.target.checked)} />
            <span className="flex flex-col min-w-0 flex-1">
              <span className="text-[13.5px] font-bold text-ink truncate">{myEmail}</span>
              <span className="text-xs text-muted font-semibold">Signed in as {user?.name || myEmail} — send a copy to me</span>
            </span>
            <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full whitespace-nowrap ${sendMe ? "bg-brand text-white" : "bg-surface border border-line text-dim"}`}>{sendMe ? "included" : "not included"}</span>
          </label>
        )}
        <Field label="Other recipients (optional)" hint="Separate multiple addresses with commas. At least one recipient — you or someone else.">
          <textarea className={`${inputCls(false)} min-h-[70px] resize-y`} value={recipients} onChange={(e) => setRecipients(e.target.value)}
            placeholder="alerts@acme.com, security@acme.com" />
        </Field>
        <ErrorText>{emailErr}</ErrorText>
      </Modal>

      <ReportSchedulesModal open={schedOpen} onClose={() => setSchedOpen(false)} orgParam={orgParam} />
    </div>
  );
}
