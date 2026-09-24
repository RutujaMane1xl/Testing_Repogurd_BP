import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { api, qs } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Card, Badge, Spinner, EmptyState, Modal, useToast } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";
import DataTable from "../components/DataTable.jsx";
import StatusPill from "../components/StatusPill.jsx";
import FindingModal from "../components/FindingModal.jsx";
import { severityLevel, severityLabel, SeverityTag, LEVEL } from "../lib/severity.jsx";

// MUST stay identical to fingerprintOf() in Backend/src/services/suppression.js.
//
// A repository-level row (a "required pattern" rule) has file "(repository)",
// line 0 and a match of "Exists" / "Does Not Exist" — so every such rule in a
// category produced the SAME fingerprint, and marking one Resolved marked them
// all. Those rows are qualified with the rule id; every ordinary finding keeps
// the original fingerprint, so existing suppressions still match.
const REPO_LEVEL_FILE = "(repository)";
const fpOf = (f) => {
  const base = `${f.category || ""}|${f.file || ""}|${f.line ?? ""}|${f.match || ""}`;
  return f.file === REPO_LEVEL_FILE && f.patternId ? `${base}|${f.patternId}` : base;
};

const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };
const patTone = { danger: "red", warn: "yellow", info: "blue" };

// Does a finding row fall under a status chip? ONE predicate, shared by the
// table filter and the chip counts, so the number on a chip is exactly the rows
// the chip shows. A feature the scan found is Implemented — the locked state —
// so it is excluded from Open, Resolved and Ignored, and from Skipped: a
// feature row is re-detected by every scan, never skipped.
const isImplementedRow = (x) => x._feature && x._present;
function matchesStatus(x, status) {
  if (!status) return true;
  if (status === "implemented") return isImplementedRow(x);
  if (status === "skipped") return !!x._sup && !x._feature;
  if (isImplementedRow(x)) return false;
  if (status === "open") return !x._sup;
  return x._sup === status; // resolved | ignored
}

export default function ScanDetail() {
  const { id } = useParams();
  const { user, isImpersonating } = useAuth();
  const isSuper = !!user?.isSuperAdmin && !isImpersonating;
  const toast = useToast();
  const [scan, setScan] = useState(null);
  const [error, setError] = useState("");
  const [levelFilter, setLevelFilter] = useState(null); // null = all severities
  const [statusFilter, setStatusFilter] = useState(null); // null|open|resolved|ignored|skipped
  const [featureFilter, setFeatureFilter] = useState(false); // show only Common Feature rows
  const [supMap, setSupMap] = useState({}); // fingerprint -> status
  const [openId, setOpenId] = useState(null); // finding._id shown in the detail modal
  const [showFindingsInfo, setShowFindingsInfo] = useState(false); // "About Findings" explainer

  // Super admins read across all orgs (the scan may belong to any tenant), then
  // act within that scan's own organization for writes.
  //
  // The findings' statuses are asked for by scan id, at the same time as the
  // scan: the server answers with the suppressions that match this scan's
  // findings (a few KB) instead of the repository's whole list (266 KB on a
  // live repository), which used to be requested only once the scan had
  // arrived.
  useEffect(() => {
    api.get("/scans/" + id + qs({ organization: isSuper ? "all" : undefined })).then(setScan).catch((e) => setError(e.message));
    api.get("/suppressions" + qs({ scan: id, organization: isSuper ? "all" : undefined }))
      .then((list) => setSupMap(Object.fromEntries(list.map((s) => [s.fingerprint, s.status]))))
      .catch(() => {});
  }, [id, isSuper]);

  const repoId = scan?.repository?._id;
  const scanOrg = scan?.organization?._id || scan?.organization; // owning org id
  const ownerOrg = isSuper ? scanOrg : undefined; // scope writes/reads to the scan's org

  // Set the status (suppress / un-suppress) for one or more findings.
  const setFindingStatus = async (findings, status, clear) => {
    if (!repoId) return;
    // patternId travels with the item so the server builds the same fingerprint
    // this page does — it is what keeps repository-level rows independent.
    const items = findings.map((f) => ({ category: f.category, file: f.file, line: f.line, match: f.match, patternId: f.patternId }));
    try {
      await api.post("/suppressions" + qs({ organization: ownerOrg }), { repository: repoId, status, items });
      setSupMap((prev) => {
        const m = { ...prev };
        items.forEach((it) => {
          const k = fpOf(it);
          if (status === "resolved" || status === "ignored") m[k] = status; else delete m[k];
        });
        return m;
      });
      clear?.();
      toast.success(`${findings.length} marked ${status}`, status === "open" ? undefined : "Skipped in future scans.");
    } catch (e) { toast.error("Update failed", e.message); }
  };

  // Give each finding a stable id, severity, and current suppression status.
  const rows = useMemo(
    () => (scan?.findings || []).map((f, i) => {
      const level = severityLevel(f);
      const feature = f.category === "common-feature";
      // The scanner states the outcome explicitly. Older scans predate that
      // field, so fall back to the severity (a found feature drops to info) and
      // then to the label wording.
      const present = feature && (typeof f.present === "boolean"
        ? f.present
        : level.key === "minor" || /^exists$/i.test(String(f.match || "")));
      return { ...f, _id: `f${i}`, _level: level, _sup: supMap[fpOf(f)] || null, _feature: feature, _present: present };
    }),
    [scan, supMap]
  );

  // Common Feature rows are STATUS, not defects: one per feature, at repository
  // level ("Exists" / "Does Not Exist"). They stay in this table — every count,
  // filter, export and suppression behaves exactly as before — but they are
  // flagged here so the table can pin them to the top and render them as status.
  const featureRows = useMemo(() => rows.filter((r) => r._feature), [rows]);
  const featuresPresent = featureRows.filter((f) => f._present).length;

  // Scan-wide severity counts — the header card and the About Findings modal
  // describe the whole scan, whatever filter is active.
  const counts = useMemo(() => {
    const c = { critical: 0, risk: 0, major: 0, minor: 0 };
    rows.forEach((r) => { c[r._level.key]++; });
    return c;
  }, [rows]);

  // The same tally with Common Features taken out — a missing feature is status,
  // not a Major defect, so it belongs on its own chip and nowhere else.
  //
  // Deliberately separate from `counts` above, which still describes the whole
  // scan: the header card and the About Findings modal are unchanged by this.
  // This one decides only which severity chips exist.
  const defectCounts = useMemo(() => {
    const c = { critical: 0, risk: 0, major: 0, minor: 0 };
    rows.forEach((r) => { if (!r._feature) c[r._level.key]++; });
    return c;
  }, [rows]);

  // Chip counts. Each strip is counted with its OWN filter removed and every
  // other filter applied — the rule Bug History's facets use — so the chip you
  // click never zeroes its neighbours, and the other strip answers "how are
  // THESE rows split": click Minor and the status strip shows how the Minor
  // rows divide into Open / Resolved / Ignored / Skipped / Implemented.
  const chipLevelCounts = useMemo(() => {
    const c = { critical: 0, risk: 0, major: 0, minor: 0, all: 0 };
    rows.forEach((r) => {
      if (!matchesStatus(r, statusFilter) || (featureFilter && !r._feature)) return;
      // "All" is every row, features included — the strip still has to account
      // for the whole scan. Only the per-severity buckets skip them.
      if (!r._feature) c[r._level.key]++;
      c.all++;
    });
    return c;
  }, [rows, statusFilter, featureFilter]);
  // Severity and Common Features are now one choice — a row is a defect of some
  // severity or it is a feature, never both — so this no longer intersects with
  // the severity filter. It drops its own filter and keeps status.
  const chipFeatureCount = useMemo(
    () => rows.filter((r) => r._feature && matchesStatus(r, statusFilter)).length,
    [rows, statusFilter]
  );

  // Status counts for the status strip, scoped by severity + the feature
  // toggle. "skipped" = suppressed on future scans (resolved OR ignored).
  const statusCounts = useMemo(() => {
    const c = { open: 0, resolved: 0, ignored: 0, skipped: 0, implemented: 0, all: 0 };
    rows.forEach((r) => {
      // A severity chip no longer holds features, so picking one drops them here
      // too — otherwise the status strip would count rows the table is not showing.
      if ((levelFilter && (r._feature || r._level.key !== levelFilter)) || (featureFilter && !r._feature)) return;
      c.all++;
      // A feature the scan actually found is Implemented, whatever anyone set
      // earlier — the code is the truth, so it is neither Open nor suppressed.
      if (isImplementedRow(r)) { c.implemented++; return; }
      if (r._sup === "resolved") { c.resolved++; if (!r._feature) c.skipped++; }
      else if (r._sup === "ignored") { c.ignored++; if (!r._feature) c.skipped++; }
      else c.open++;
    });
    return c;
  }, [rows, levelFilter, featureFilter]);

  if (error) return <EmptyState icon="⚠" title="Scan not found" hint={error} />;
  if (!scan) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  const stored = scan.findings?.length || 0;
  const total = scan.findingsCount || 0;

  const columns = [
    { key: "patternName", header: "Type", sortable: true,
      // A feature row shows its name and nothing else: the Severity cell beside
      // it already reads "Common Feature", so the badge that used to sit here
      // said the same thing twice — 199 identical pills down the page. Ordinary
      // findings keep their severity-toned badge. Display only; `sortValue` was
      // never the badge, so sorting by Type still sorts by the name.
      render: (f) => (f._feature
        ? <span className="text-ink font-semibold">{f.patternName}</span>
        : <Badge tone={patTone[f.severity]}>{f.patternName}</Badge>) },
    { key: "severity", header: "Severity", sortable: true,
      // Feature rows sort ABOVE every severity so they sit at the top of the
      // default (severity, desc) view — the whole point of putting them here.
      // Their own Severity tag is untouched, so counts and filters are unchanged.
      // Sorting by any other column, or by severity ascending, treats them
      // normally again.
      // Missing features rank above present ones: a feature that still needs
      // implementing is the actionable row, so it leads.
      sortValue: (f) => (f._feature ? LEVEL.critical.rank + (f._present ? 1 : 2) : f._level.rank),
      // The export carries the same words the cell shows, so a spreadsheet can
      // be filtered on "Common Feature" rather than a Major that never was one.
      exportValue: (f) => severityLabel(f),
      render: (f) => <SeverityTag finding={f} /> },
    { key: "match", header: "Match", sortable: true, className: "font-mono text-xs break-all text-ink max-w-md",
      render: (f) => (f._feature
        ? <Badge tone={f._present ? "green" : "yellow"}>{f.match}</Badge>
        : <span className="font-mono text-xs break-all text-ink">{f.match}</span>) },
    { key: "file", header: "File", sortable: true, className: "font-mono text-xs text-muted",
      // "(repository)" says nothing. Show where the marker was found, or the
      // marker a developer needs to add.
      exportValue: (f) => (f._feature ? (f._present ? `${f.foundFile || ""}${f.foundFile ? ":" + f.foundLine : ""}` : f.pattern || f.file) : f.file),
      render: (f) => {
        if (!f._feature) return <span className="font-mono text-xs text-muted">{f.file}</span>;
        const text = f._present
          ? (f.foundFile ? `${f.foundFile}:${f.foundLine}` : "found in this repository")
          : (f.marker || "not found in this repository");
        // Which of the two sources satisfied it: a code comment, or a
        // `.featureos` manifest declaration. Scans from before the manifest
        // pass carry no source and show none.
        const source = f._present && f.foundFile ? f.foundSource : null;
        return (
          <span className="font-mono text-xs text-muted break-all">
            {text}
            {source && (
              <span className={`ml-2 font-sans text-[10px] font-bold tracking-wider uppercase px-1.5 py-px rounded border ${source === "manifest" ? "border-brand/50 text-brand" : "border-line2 text-muted"}`}>{source}</span>
            )}
          </span>
        );
      } },
    { key: "line", header: "Line", sortable: true,
      // Line 0 does not exist — a repository-level row has no line.
      exportValue: (f) => (f._feature ? "" : f.line),
      render: (f) => (f._feature ? <span className="text-muted">—</span> : f.line) },
    { key: "status", header: "Status", hideable: false,
      exportValue: (f) => (f._feature && f._present ? "implemented" : f._sup || "open"),
      // stopPropagation: the row itself opens the detail modal, and changing a
      // status from the pill must not also open it.
      render: (f) => {
        // A feature the scan actually found is Implemented — decided by the
        // code, so there is nothing to choose. Marking something that
        // demonstrably exists as "Ignored" would only be a contradiction.
        if (f._feature && f._present) {
          return (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ok"
              title="Found in the repository by this scan. Set by the scan, not editable.">
              <Icon name="check" className="w-3.5 h-3.5" /> Implemented
            </span>
          );
        }
        // Everything else — including a MISSING feature — keeps the normal
        // control. Safe for feature rows because the scanner exempts them from
        // suppression, so setting a status records a decision without ever
        // removing the row from a later scan.
        return (
          <span onClick={(e) => e.stopPropagation()}>
            <StatusPill value={f._sup || "open"} options={["open", "resolved", "ignored"]} suppressed={!!f._sup && !f._feature}
              onChange={(s) => setFindingStatus([f], s)} />
          </span>
        );
      } },
  ];

  // Rows shown in the table, filtered by the active severity AND status chips.
  // (Plain computation — must stay below the early returns, so no hook here.)
  // A severity chip returns defects only — the features it used to sweep up are
  // reachable from their own chip instead.
  let visibleRows = levelFilter ? rows.filter((x) => !x._feature && x._level.key === levelFilter) : rows;
  if (featureFilter) visibleRows = visibleRows.filter((x) => x._feature);
  // Same predicate the status chips are counted with (matchesStatus, top of
  // file), so a chip's number is exactly the rows it shows.
  if (statusFilter) visibleRows = visibleRows.filter((x) => matchesStatus(x, statusFilter));

  // Index of the finding shown in the detail modal, within the CURRENTLY VISIBLE
  // rows — so prev/next walk the filtered list, and a finding that a filter
  // change hides simply closes the modal (-1) rather than showing the wrong one.
  const openIdx = openId ? visibleRows.findIndex((r) => r._id === openId) : -1;

  // ---- Shared chip styling for the severity + status filter rows ----
  const facetLabel = "text-[10px] uppercase tracking-wider text-muted font-bold w-[58px] shrink-0";
  const allCls = (active) =>
    `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border transition select-none ${active ? "bg-brand text-white border-brand shadow-sm shadow-brand/20" : "border-line text-dim hover:text-ink hover:border-line2"}`;
  const dotCls = (tint, active, disabled = false) =>
    `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition select-none ring-1 ${tint} ${disabled ? "opacity-35 cursor-not-allowed ring-transparent" : active ? "ring-current shadow-sm" : "ring-transparent opacity-85 hover:opacity-100"}`;
  const num = (n, active) => <span className={`tabular-nums ${active ? "opacity-90" : "opacity-55"}`}>{n}</span>;

  // Clickable severity filter chips shown in the table's facets row.
  const Chips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Severity</span>
      <button onClick={() => setLevelFilter(null)} className={allCls(levelFilter === null)}>All {num(chipLevelCounts.all, levelFilter === null)}</button>
      {/* A level the scan has none of stays hidden, as before. One that only the
          current status selection empties is dimmed and disabled instead, so the
          strip keeps its shape — never while it is the active chip, though, or
          it could not be clicked off. */}
      {Object.values(LEVEL).reverse().map((l) => defectCounts[l.key] > 0 && (
        <button key={l.key} disabled={!chipLevelCounts[l.key] && levelFilter !== l.key}
          onClick={() => setLevelFilter(levelFilter === l.key ? null : l.key)}
          className={dotCls(l.cls, levelFilter === l.key, !chipLevelCounts[l.key] && levelFilter !== l.key)}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> {l.label} {num(chipLevelCounts[l.key], levelFilter === l.key)}
        </button>
      ))}
      {/* Common Features sits on this row rather than one of its own: it filters
          the same table, and a third labelled row for a single chip was more
          chrome than it earned. Shown only when the scan has feature rows. */}
      {featureRows.length > 0 && (
        <button
          disabled={!chipFeatureCount && !featureFilter}
          onClick={() => setFeatureFilter((v) => !v)}
          title={`${featuresPresent} of ${featureRows.length} present`}
          className={dotCls("bg-brand/15 text-brand", featureFilter, !chipFeatureCount && !featureFilter)}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" /> Common Features {num(chipFeatureCount, featureFilter)}
        </button>
      )}
    </div>
  );

  // Status filter chips — the full lifecycle is always shown; statuses with no
  // findings are dimmed and disabled so the row stays balanced and discoverable.
  const STATUS_CHIPS = [
    { key: "open", label: "Open", tint: "bg-brand/15 text-brand" },
    { key: "resolved", label: "Resolved", tint: "bg-ok/15 text-ok" },
    { key: "ignored", label: "Ignored", tint: "bg-surface2 text-dim" },
    { key: "skipped", label: "Skipped", tint: "bg-warn/15 text-warn" },
    // Features the scan found in the repository. Set by the scan, not by a user.
    { key: "implemented", label: "Implemented", tint: "bg-ok/15 text-ok" },
  ];
  const StatusChips = () => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className={facetLabel}>Status</span>
      <button onClick={() => setStatusFilter(null)} className={allCls(statusFilter === null)}>All {num(statusCounts.all, statusFilter === null)}</button>
      {STATUS_CHIPS.map((s) => {
        const n = statusCounts[s.key];
        const active = statusFilter === s.key;
        // Never disabled while active, or the chip could not be clicked off
        // after the other strip's selection emptied it.
        return (
          <button key={s.key} disabled={!n && !active} onClick={() => setStatusFilter(active ? null : s.key)} className={dotCls(s.tint, active, !n && !active)}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" /> {s.label} {num(n, active)}
          </button>
        );
      })}
    </div>
  );

  return (
    <div>
      <Link to="/scans" className="inline-flex items-center gap-1 text-sm text-dim hover:text-ink mb-4">
        <Icon name="chevronLeft" className="w-4 h-4" /> Scans
      </Link>

      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="text-[22px] font-bold text-ink tracking-tight">{scan.repository?.name || "Repository"}</h1>
          <div className="flex items-center gap-2 mt-2 text-sm text-dim">
            <Badge tone={statusTone[scan.status]} dot>{scan.status}</Badge>
            <span>{(Array.isArray(scan.categories) && scan.categories.length) ? `${scan.categories.length} categories` : "All categories"}</span>
            <span className="text-line2">·</span>
            <span className="capitalize">{scan.trigger}</span>
            <span className="text-line2">·</span>
            <span>{new Date(scan.createdAt).toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          // `info` puts an ⓘ on the card that opens the "About Findings" explainer
          // below. Display only — the number and how it is computed are unchanged.
          { label: "Findings", value: total.toLocaleString(), icon: "scan", tone: "bg-brand/12 text-brand", info: () => setShowFindingsInfo(true) },
          { label: "Files scanned", value: scan.filesScanned?.toLocaleString() || 0, icon: "repo", tone: "bg-violet-500/12 text-violet-300" },
          { label: "Duration", value: `${(scan.durationMs / 1000).toFixed(1)}s`, icon: "schedule", tone: "bg-warn/12 text-warn" },
          { label: "Critical + Risk", value: counts.critical + counts.risk, icon: "alert", tone: "bg-danger/12 text-danger" },
        ].map((s) => (
          <Card key={s.label} className="card-hover relative">
            {s.info && (
              <button type="button" onClick={s.info} title="What does this count?" aria-label="About Findings"
                className="absolute top-3 right-3 w-7 h-7 grid place-items-center rounded-lg text-dim hover:text-ink hover:bg-surface2">
                <Icon name="info" className="w-4 h-4" />
              </button>
            )}
            <div className={`w-9 h-9 grid place-items-center rounded-lg ${s.tone} mb-3`}><Icon name={s.icon} className="w-[18px] h-[18px]" /></div>
            <p className="text-[26px] font-bold text-ink leading-none">{s.value}</p>
            <p className="text-sm text-dim mt-1.5">{s.label}</p>
          </Card>
        ))}
      </div>

      {/* "About Findings" — what the headline number counts. Reads `total` and
          `counts` exactly as the cards above do, so the figures always agree. */}
      <Modal open={showFindingsInfo} onClose={() => setShowFindingsInfo(false)} title="About Findings"
        footer={<button className="btn-ghost" onClick={() => setShowFindingsInfo(false)}>Got it</button>}>
        <div className="flex flex-col gap-4 text-sm text-dim">
          <p className="text-base font-semibold text-ink leading-snug">A finding is one match of one scan rule at one place in the code.</p>
          <p><b className="text-ink font-semibold">Findings</b> is the total number of matches in this scan — every rule, every severity — after anything you marked Resolved or Ignored on an earlier scan of this repository has been removed. The same value on five lines is five findings: it counts occurrences, not distinct problems.</p>

          <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-line bg-surface2 overflow-hidden">
            {[
              ["Findings", total, "text-ink"],
              ["Critical + Risk", counts.critical + counts.risk, "text-danger"],
              ["Major + Minor", counts.major + counts.minor, "text-ink"],
            ].map(([k, v, tone], i) => (
              <div key={k} className={`px-3 py-2.5 ${i < 2 ? "border-b sm:border-b-0 sm:border-r border-line" : ""}`}>
                <p className="text-[10.5px] font-semibold tracking-[.08em] uppercase text-muted">{k}</p>
                <p className={`text-lg font-bold tabular-nums leading-tight mt-0.5 ${tone}`}>{v.toLocaleString()}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                <span className="w-[18px] h-[18px] grid place-items-center rounded-md bg-ok/15 text-ok text-[11px] font-bold" aria-hidden="true">✓</span>Counted
              </h4>
              <ul className="m-0 pl-3.5 list-disc marker:text-line2 flex flex-col gap-1.5 text-[13px] leading-snug">
                <li><b className="text-ink font-semibold">Built-in rules</b> — secrets, credentials, PII, links, network addresses, contact details.</li>
                <li><b className="text-ink font-semibold">Custom rules</b> — your organisation's rules and the shared rule packs.</li>
                <li><b className="text-ink font-semibold">One status row per required-pattern rule</b>, such as a Common Feature: Exists when its marker sits in a code comment or a JSON file inside a <code>.featureos</code> folder declares it, otherwise Does Not Exist.</li>
              </ul>
            </div>
            <div>
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-ink mb-2">
                <span className="w-[18px] h-[18px] grid place-items-center rounded-md bg-surface2 border border-line2 text-muted text-[11px] font-bold" aria-hidden="true">–</span>Not counted
              </h4>
              <ul className="m-0 pl-3.5 list-disc marker:text-line2 flex flex-col gap-1.5 text-[13px] leading-snug">
                <li><b className="text-ink font-semibold">Matches suppressed earlier</b> — marked Resolved or Ignored on a previous scan.</li>
                <li><b className="text-ink font-semibold">Text inside comments</b> — stripped before matching; Common Feature markers are the exception.</li>
                <li><b className="text-ink font-semibold">Skipped files</b> — binaries, lock files, ignored paths and your excluded extensions, folders and files.</li>
              </ul>
            </div>
          </div>

          <p><b className="text-ink font-semibold">Critical + Risk</b> is the part of this number classed as Critical (secrets, credentials, danger-rated rules) or Security Risk (PII, links to internal addresses). Everything else is Major or Minor.</p>
          <p><b className="text-ink font-semibold">Findings are not Bugs.</b> A finding is scan evidence. Only secrets, credentials, PII and custom rules with auto-create bug switched on become Bugs (up to 15,000 per scan). Common Features never do.</p>

          <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3 bg-brand/8 border border-brand/25 text-ink text-[13px]">
            <Icon name="info" className="w-4 h-4 mt-0.5 text-brand shrink-0" />
            <span>A scan stores up to <b className="font-semibold">15,000</b> findings. This counter always shows the true total, so it can be higher than the table below on a very noisy repository.</span>
          </div>
        </div>
      </Modal>

      {scan.error && <p className="text-danger text-sm mb-4">Error: {scan.error}</p>}

      <div className="flex items-start gap-2.5 text-sm rounded-xl px-4 py-3 mb-4 bg-brand/8 border border-brand/25 text-ink">
        <Icon name="alert" className="w-4 h-4 mt-0.5 text-brand shrink-0" />
        <span>Mark findings <b className="text-ok">Resolved</b> or <b className="text-muted">Ignored</b> to suppress them — they'll be skipped on this repository's future scans. Set back to <b>Open</b> to un-suppress.{" "}
          <Link to={`/issue-groups?repository=${repoId}&scan=${scan._id}`} className="text-brand font-semibold whitespace-nowrap hover:underline">Go to Similar Bugs Groups →</Link></span>
      </div>

      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-dim">Findings</h2>
        {total > stored && (
          <span className="text-xs text-muted">Showing first {stored.toLocaleString()} of {total.toLocaleString()} (capped)</span>
        )}
      </div>

      {/* Row click opens the full detail modal. Prev/next walk `visibleRows`,
          so the modal follows whatever severity/status filter is active. */}
      {openIdx >= 0 && (
        <FindingModal
          finding={visibleRows[openIdx]}
          scan={scan}
          organization={ownerOrg}
          supStatus={visibleRows[openIdx]._sup}
          occurrences={rows.filter((r) => r.patternId === visibleRows[openIdx].patternId).length}
          index={openIdx}
          total={visibleRows.length}
          onPrev={() => openIdx > 0 && setOpenId(visibleRows[openIdx - 1]._id)}
          onNext={() => openIdx < visibleRows.length - 1 && setOpenId(visibleRows[openIdx + 1]._id)}
          onStatus={(s) => setFindingStatus([visibleRows[openIdx]], s)}
          onClose={() => setOpenId(null)}
        />
      )}

      <DataTable
        columns={columns}
        rows={visibleRows}
        exportName={`${scan.repository?.name || "scan"}-findings`}
        initialSort={{ key: "severity", dir: "desc" }}
        pageSize={25}
        selectable
        onRowClick={(f) => setOpenId(f._id)}
        emptyIcon="🔍"
        emptyTitle="No findings"
        emptyHint="This scan produced no matches."
        facets={
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface2/40 px-3 py-2.5">
            <Chips />
            <div className="h-px bg-line/70" />
            <StatusChips />
          </div>
        }
        bulkActions={(ids, clear) => {
          const picked = visibleRows.filter((r) => ids.includes(r._id));
          return (
            <>
              <button onClick={() => setFindingStatus(picked, "resolved", clear)} className="px-2.5 py-1 rounded-lg bg-ok/12 border border-ok/40 text-ok text-xs inline-flex items-center gap-1.5"><Icon name="check" className="w-3.5 h-3.5" /> Resolve</button>
              <button onClick={() => setFindingStatus(picked, "ignored", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs inline-flex items-center gap-1.5"><Icon name="x" className="w-3.5 h-3.5" /> Ignore</button>
              <button onClick={() => setFindingStatus(picked, "open", clear)} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs">Reopen</button>
            </>
          );
        }}
      />
    </div>
  );
}
