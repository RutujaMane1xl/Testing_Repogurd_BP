import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { Modal, Field, Select, Spinner } from "./ui.jsx";
import { Icon } from "./icons.jsx";
import CategoryPicker from "./CategoryPicker.jsx";

const SCAN_TYPES = [
  { value: "full", label: "Full Scan" },
  { value: "security", label: "Security Scan" },
  { value: "accessibility", label: "Accessibility Scan" },
  { value: "performance", label: "Performance Scan" },
  { value: "bug", label: "Bug Scan" },
];

const STEPS = [
  { key: "clone", label: "Clone" },
  { key: "scan", label: "Scan files" },
  { key: "detect", label: "Detect" },
  { key: "report", label: "Report" },
];
// Map a backend phase to the active step index.
const PHASE_STEP = { queued: 0, cloning: 0, scanning: 1, analyzing: 2, finalizing: 3, completed: 4, failed: 1 };
const PHASE_LABEL = {
  queued: "Preparing…", cloning: "Cloning repository…", scanning: "Scanning files…",
  analyzing: "Analyzing findings…", finalizing: "Generating report…", completed: "Done", failed: "Failed",
};

/** props: open, onClose, repo, onDone */
export default function ScanModal({ open, onClose, repo, onDone }) {
  const navigate = useNavigate();
  const [scanType, setScanType] = useState("full");
  const [categories, setCategories] = useState([]);
  const [stage, setStage] = useState("config"); // config | scanning | complete | failed
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [scanId, setScanId] = useState(null);
  const [prog, setProg] = useState({ progress: 0, phase: "queued", filesScanned: 0, findingsCount: 0, totalFiles: 0, currentFile: "" });
  const [result, setResult] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);

  useEffect(() => {
    if (open) {
      setScanType("full");
      setCategories(repo?.scanCategories || []);
      setStage("config"); setError(""); setScanId(null); setResult(null);
      setProg({ progress: 0, phase: "queued", filesScanned: 0, findingsCount: 0, totalFiles: 0, currentFile: "" });
    }
  }, [open, repo]);

  // Elapsed-time ticker while scanning.
  useEffect(() => {
    if (stage !== "scanning") return;
    const t = setInterval(() => setElapsed((Date.now() - startRef.current) / 1000), 100);
    return () => clearInterval(t);
  }, [stage]);

  // Poll progress while a scan is running.
  useEffect(() => {
    if (stage !== "scanning" || !scanId) return;
    let stop = false;
    const tick = async () => {
      try {
        const p = await api.get(`/scans/${scanId}/progress`);
        if (stop) return;
        setProg(p);
        if (p.status === "completed") {
          const full = await api.get(`/scans/${scanId}`).catch(() => p);
          if (!stop) { setResult(full); setStage("complete"); onDone?.(); }
        } else if (p.status === "failed") {
          setError(p.error || "Scan failed."); setStage("failed"); onDone?.();
        }
      } catch { /* keep polling */ }
    };
    const id = setInterval(tick, 700);
    tick();
    return () => { stop = true; clearInterval(id); };
  }, [stage, scanId]);

  const start = async () => {
    setStarting(true); setError("");
    try {
      const scan = await api.post("/scans/run", { repositoryId: repo._id, scanType, categories });
      startRef.current = Date.now(); setElapsed(0);
      setScanId(scan._id); setStage("scanning");
    } catch (e) { setError(e.message); } finally { setStarting(false); }
  };

  const activeStep = PHASE_STEP[prog.phase] ?? (stage === "complete" ? 4 : 0);
  const pct = stage === "complete" ? 100 : Math.max(0, Math.min(100, Math.round(prog.progress || 0)));
  const dur = result ? (result.durationMs / 1000).toFixed(1) : elapsed.toFixed(1);
  const highRisk = (result?.findings || []).filter((f) => f.severity === "danger").length;

  const title =
    stage === "scanning" ? `Running scan · ${repo?.name || ""}` :
    stage === "complete" ? `Scan complete · ${repo?.name || ""}` :
    stage === "failed" ? `Scan failed · ${repo?.name || ""}` :
    `Run Scan · ${repo?.name || ""}`;

  const footer =
    stage === "scanning" ? (
      <>
        <span className="text-xs text-muted mr-auto inline-flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-ok animate-ping" /> Scanning… you can keep working while this runs.
        </span>
        <button className="btn-ghost" onClick={onClose}>Run in background</button>
      </>
    ) : stage === "complete" ? (
      <>
        <button className="btn-ghost" onClick={onClose}>Close</button>
        <button className="btn-primary" onClick={() => { onClose(); navigate(`/scans/${scanId}`); }}>
          <Icon name="eye" className="w-4 h-4" /> View report
        </button>
      </>
    ) : stage === "failed" ? (
      <>
        <button className="btn-ghost" onClick={onClose}>Close</button>
        <button className="btn-primary" onClick={() => setStage("config")}>
          <Icon name="refresh" className="w-4 h-4" /> Retry scan
        </button>
      </>
    ) : (
      <>
        <button className="btn-ghost" onClick={onClose}>Close</button>
        <button className="btn-primary" onClick={start} disabled={starting}>
          {starting ? <Spinner /> : <><Icon name="play" className="w-4 h-4" /> Start Scan</>}
        </button>
      </>
    );

  const locked = stage === "scanning"; // ignore backdrop/Esc mid-scan (✕ + "Run in background" still work)

  return (
    <Modal open={open} onClose={onClose} wide title={title} footer={footer}
      closeOnBackdrop={!locked} closeOnEsc={!locked}>
      <style>{`
        @keyframes awt-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
        .awt-shimmer::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent);background-size:200% 100%;animation:awt-shimmer 1.3s linear infinite}
        @keyframes awt-spin{to{transform:rotate(360deg)}}
        .awt-spin{animation:awt-spin .7s linear infinite}
        @keyframes awt-pop{0%{transform:scale(.6);opacity:0}100%{transform:scale(1);opacity:1}}
        .awt-pop{animation:awt-pop .4s cubic-bezier(.2,1.4,.4,1)}
      `}</style>

      {/* ---------- CONFIG ---------- */}
      {stage === "config" && (
        <div className="space-y-5">
          <Field label="Scan type">
            <Select value={scanType} onChange={setScanType} options={SCAN_TYPES} />
          </Field>
          <div>
            <label className="label">Patterns to check</label>
            <p className="text-[11px] text-muted mb-2">Leave all selected for a complete scan, or narrow to specific categories.</p>
            <CategoryPicker value={categories} onChange={setCategories} />
          </div>
          {error && <p className="text-danger text-sm">{error}</p>}
        </div>
      )}

      {/* ---------- SCANNING ---------- */}
      {stage === "scanning" && (
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm font-semibold text-ink">{PHASE_LABEL[prog.phase] || "Scanning…"}</span>
            <span className="text-2xl font-extrabold text-ok tabular-nums">{pct}%</span>
          </div>
          <div className="h-3 rounded-full bg-surface2 border border-line overflow-hidden">
            <div className="relative h-full rounded-full bg-ok transition-[width] duration-500 awt-shimmer" style={{ width: `${Math.max(pct, 3)}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted font-mono truncate">
            <span className="text-dim">›</span> {prog.currentFile ? `scanning ${prog.currentFile}` : (PHASE_LABEL[prog.phase] || "working…").toLowerCase()}
          </p>

          {/* stepper */}
          <div className="flex mt-6 mb-1">
            {STEPS.map((s, i) => {
              const done = i < activeStep, active = i === activeStep;
              return (
                <div key={s.key} className="flex-1 text-center relative">
                  {i > 0 && <span className={`absolute top-[15px] -left-1/2 w-full h-0.5 ${done || active ? "bg-ok" : "bg-line"}`} />}
                  <div className={`relative z-10 w-[30px] h-[30px] rounded-full grid place-items-center mx-auto mb-1.5 border-2 transition
                    ${done ? "bg-ok border-ok text-white" : active ? "bg-surface border-ok text-ok ring-4 ring-ok/15" : "bg-surface2 border-line text-muted"}`}>
                    {done ? <Icon name="check" className="w-4 h-4" />
                      : active ? <span className="w-3.5 h-3.5 rounded-full border-2 border-ok/25 border-t-ok awt-spin" />
                      : <span className="text-[11px] font-bold">{i + 1}</span>}
                  </div>
                  <div className={`text-[11px] font-semibold ${done || active ? "text-dim" : "text-muted"}`}>{s.label}</div>
                </div>
              );
            })}
          </div>

          {/* live stats */}
          <div className="grid grid-cols-3 gap-2.5 mt-5">
            {[
              [Number(prog.filesScanned || 0).toLocaleString(), "Files scanned", "text-ink"],
              [Number(prog.findingsCount || 0).toLocaleString(), "Findings", "text-ok"],
              [`${dur}s`, "Elapsed", "text-ink"],
            ].map(([v, l, c]) => (
              <div key={l} className="rounded-xl bg-surface2 border border-line px-3.5 py-3">
                <p className={`text-xl font-extrabold tabular-nums ${c}`}>{v}</p>
                <p className="text-[11px] uppercase tracking-wide text-muted mt-0.5">{l}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- COMPLETE ---------- */}
      {stage === "complete" && (
        <div className="text-center py-1">
          <div className="awt-pop w-16 h-16 rounded-full bg-ok/12 grid place-items-center mx-auto mb-3.5">
            <Icon name="check" className="w-8 h-8 text-ok" />
          </div>
          <h3 className="text-lg font-bold text-ink">Scan complete</h3>
          <p className="text-sm text-muted mt-0.5">{repo?.name} · finished in {dur}s</p>
          <div className="grid grid-cols-4 gap-2.5 mt-5 text-center">
            {[
              [Number(result?.findingsCount || 0).toLocaleString(), "Findings", "text-ok"],
              [Number(result?.filesScanned || 0).toLocaleString(), "Files", "text-ink"],
              [highRisk.toLocaleString(), "High risk", highRisk ? "text-danger" : "text-ink"],
              [`${dur}s`, "Duration", "text-ink"],
            ].map(([v, l, c]) => (
              <div key={l} className="rounded-xl bg-surface2 border border-line px-2 py-3">
                <p className={`text-xl font-extrabold tabular-nums ${c}`}>{v}</p>
                <p className="text-[11px] uppercase tracking-wide text-muted mt-0.5">{l}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- FAILED ---------- */}
      {stage === "failed" && (
        <div className="text-center py-1">
          <div className="awt-pop w-16 h-16 rounded-full bg-danger/12 grid place-items-center mx-auto mb-3.5">
            <Icon name="x" className="w-8 h-8 text-danger" />
          </div>
          <h3 className="text-lg font-bold text-ink">Scan failed</h3>
          <p className="text-sm text-muted mt-0.5">{repo?.name} · stopped after {dur}s</p>
          <div className="mt-4 text-left text-sm rounded-lg px-4 py-3 bg-danger/10 border border-danger/30 text-danger">
            <b>Error:</b> {error}
          </div>
        </div>
      )}
    </Modal>
  );
}
