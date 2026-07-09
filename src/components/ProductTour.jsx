import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons.jsx";

const POPOVER_W = 290;
const PAD = 6; // spotlight padding around the target

// Interactive product tour. Dims the page, spotlights one target element at a
// time (via `data-tour="<key>"`) and shows a coach-mark popover with Back/Next/
// Skip. Pure UI — no data dependencies. On narrow screens (sidebar is a drawer)
// it falls back to a centered popover with no spotlight.
export default function ProductTour({ open, steps, onClose }) {
  const [active, setActive] = useState([]);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [, force] = useState(0); // re-render on resize

  const targetEl = (s) => (s?.target ? document.querySelector(`[data-tour="${s.target}"]`) : null);

  // When the tour opens, keep only steps whose target exists (or that are
  // target-less), so role-hidden menu items are skipped.
  useEffect(() => {
    if (!open) return;
    const present = (steps || []).filter((s) => !s.target || targetEl(s));
    setActive(present);
    setI(0);
  }, [open, steps]);

  const step = active[i];
  const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;

  const measure = useCallback(() => {
    if (!step || !step.target || isMobile) { setRect(null); return; }
    const el = targetEl(step);
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.left < 0 || r.top < 0) { setRect(null); return; }
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [step, isMobile]);

  useLayoutEffect(() => { if (open) measure(); }, [open, i, measure]);

  useEffect(() => {
    if (!open) return;
    const h = () => { force((n) => n + 1); measure(); };
    window.addEventListener("resize", h);
    window.addEventListener("scroll", h, true);
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", h);
      window.removeEventListener("scroll", h, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, measure, onClose]);

  if (!open || !step) return null;

  const last = i === active.length - 1;
  const next = () => (last ? onClose?.() : setI((n) => n + 1));
  const back = () => setI((n) => Math.max(0, n - 1));

  // Popover placement: to the right of the target when there's room, else below;
  // centered when there's no spotlight (mobile / missing target / final step).
  let popStyle;
  if (rect) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const rightSpace = vw - (rect.left + rect.width);
    if (rightSpace > POPOVER_W + 24) {
      popStyle = { top: Math.min(rect.top, vh - 220), left: rect.left + rect.width + 14 };
    } else {
      popStyle = { top: rect.top + rect.height + 12, left: Math.min(Math.max(12, rect.left), vw - POPOVER_W - 12) };
    }
  } else {
    popStyle = { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  }

  return createPortal(
    <div className="fixed inset-0 z-[200]">
      {/* click-blocking backdrop (transparent; the box-shadow below paints the dim) */}
      <div className="absolute inset-0" />

      {/* spotlight hole — a transparent box over the target with a huge box-shadow */}
      {rect && (
        <div className="absolute rounded-lg pointer-events-none transition-all duration-200"
          style={{
            top: rect.top - PAD, left: rect.left - PAD,
            width: rect.width + PAD * 2, height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.62), 0 0 0 2px rgb(var(--c-accent)), 0 0 0 7px rgb(var(--c-accent) / 0.25)",
          }} />
      )}
      {/* full dim when there's no spotlight */}
      {!rect && <div className="absolute inset-0 bg-black/62" />}

      {/* coach-mark popover */}
      <div className="absolute rounded-xl border border-line2 bg-surface p-4 animate-pop"
        style={{ width: POPOVER_W, maxWidth: "calc(100vw - 24px)", boxShadow: "var(--shadow)", ...popStyle }}>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-medium text-brand">Step {i + 1} of {active.length}</span>
          <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close tour"><Icon name="x" className="w-4 h-4" /></button>
        </div>
        <h3 className="text-[15px] font-semibold text-ink mb-1">{step.title}</h3>
        <p className="text-[12.5px] text-dim leading-relaxed mb-3.5">{step.body}</p>

        {/* progress dots */}
        <div className="flex items-center gap-1.5 mb-3.5">
          {active.map((_, idx) => (
            <span key={idx} className={`h-1.5 rounded-full transition-all ${idx === i ? "w-4 bg-brand" : "w-1.5 bg-line2"}`} />
          ))}
        </div>

        <div className="flex items-center justify-between">
          <button onClick={onClose} className="text-xs text-muted hover:text-ink">Skip tour</button>
          <div className="flex gap-2">
            {i > 0 && <button onClick={back} className="btn-ghost !py-1.5 !px-3 text-sm">Back</button>}
            <button onClick={next} className="btn-primary !py-1.5 !px-3 text-sm">
              {last ? <><Icon name="check" className="w-4 h-4" /> Finish</> : <>Next <Icon name="chevronRight" className="w-4 h-4" /></>}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
