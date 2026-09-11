import { Icon } from "./icons.jsx";

// Colored pill styling per status. Uses a styled native <select> so the option
// list renders above the table (no clipping inside scroll containers).
const TONE = {
  open: "bg-surface2 border-line text-dim",
  in_progress: "bg-warn/12 border-warn/30 text-warn",
  resolved: "bg-ok/12 border-ok/40 text-ok",
  ignored: "bg-surface2 border-line2 text-muted",
  // A group whose members hold different statuses (Similar Bugs Groups).
  partly: "bg-warn/12 border-warn/30 text-warn",
};
const LABEL = { open: "Open", in_progress: "In progress", resolved: "Resolved", ignored: "Ignored", partly: "Partly" };

/**
 * props: value, onChange(status), options[], suppressed (show "skipped" tag)
 */
export default function StatusPill({ value, onChange, options = ["open", "in_progress", "resolved", "ignored"], suppressed }) {
  return (
    <div className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <div className="relative">
        <select value={value} onChange={(e) => onChange(e.target.value)}
          className={`appearance-none cursor-pointer pl-2.5 pr-7 py-1 rounded-lg border text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand/20 ${TONE[value] || TONE.open}`}>
          {options.map((s) => <option key={s} value={s} className="bg-surface text-ink">{LABEL[s] || s}</option>)}
        </select>
        <Icon name="chevronDown" className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
      </div>
      {suppressed && (
        <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded whitespace-nowrap ${value === "resolved" ? "bg-ok/12 text-ok" : "bg-surface2 text-muted"}`}>skipped</span>
      )}
    </div>
  );
}
