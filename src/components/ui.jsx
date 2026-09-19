import { createContext, useContext, useEffect, useState, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons.jsx";
import { HowItWorks } from "../guides.jsx";

/* ---------------- Page header ---------------- */
export function PageHeader({ title, subtitle, actions, guideAction }) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="text-[22px] font-bold text-ink tracking-tight">{title}</h1>
          {subtitle && <p className="text-dim mt-1 text-sm">{subtitle}</p>}
        </div>
        {actions && <div className="flex gap-2 shrink-0">{actions}</div>}
      </div>
      {/* Per-page "How it works" guide renders directly under the heading. */}
      <HowItWorks action={guideAction} />
    </>
  );
}

/* ---------------- Card ---------------- */
export function Card({ children, className = "", pad = true }) {
  return <div className={`card ${pad ? "card-pad" : ""} ${className}`}>{children}</div>;
}

/* ---------------- Spinner ---------------- */
export function Spinner({ className = "w-4 h-4" }) {
  return <span className={`inline-block ${className} border-2 border-current/30 border-t-current rounded-full animate-spin`} />;
}

/* ---------------- Skeleton ---------------- */
export function Skeleton({ className = "h-4 w-full" }) {
  return <span className={`skeleton block ${className}`} />;
}

/* ---------------- Badge ---------------- */
const BADGE = {
  slate: "bg-surface2 text-dim",
  blue: "bg-brand/15 text-brand",
  brand: "bg-brand/15 text-brand",
  green: "bg-ok/15 text-ok",
  yellow: "bg-warn/15 text-warn",
  red: "bg-danger/15 text-danger",
  purple: "bg-brand/15 text-brand",
};
export function Badge({ children, tone = "slate", dot = false }) {
  if (dot) {
    const dc = { green: "bg-ok", red: "bg-danger", yellow: "bg-warn", blue: "bg-brand", brand: "bg-brand", slate: "bg-muted" }[tone] || "bg-muted";
    const tc = { green: "text-ok", red: "text-danger", yellow: "text-warn", blue: "text-brand", brand: "text-brand", slate: "text-dim" }[tone] || "text-dim";
    return (
      <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${tc}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${dc} ${tone === "blue" || tone === "brand" ? "" : ""}`} />
        {children}
      </span>
    );
  }
  return <span className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-semibold ${BADGE[tone] || BADGE.slate}`}>{children}</span>;
}

/* ---------------- Field / Select ---------------- */
export function RequiredMark() {
  return <span className="text-danger ml-0.5" aria-hidden="true" title="Required">*</span>;
}

export function Field({ label, children, hint, required, error, className }) {
  return (
    <div className={className}>
      {label && (
        <label className="label">
          {label}{required && <RequiredMark />}
        </label>
      )}
      {children}
      {error
        ? <p className="text-danger text-[11px] mt-1.5">{error}</p>
        : hint && <p className="text-[11px] text-muted mt-1.5">{hint}</p>}
    </div>
  );
}

export function Select({ value, onChange, options, className = "", invalid = false }) {
  return (
    <select
      className={`input ${invalid ? "border-danger focus:border-danger focus:ring-danger/20" : ""} ${className}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {/* An option may instead be a group — { label, options: [...] } — which
          renders as an <optgroup>. Every existing caller passes flat options
          and is unaffected; the browser handles the indenting, the keyboard
          and the screen-reader announcement for free. */}
      {options.map((o) =>
        Array.isArray(o.options) ? (
          <optgroup key={o.label} label={o.label}>
            {o.options.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </optgroup>
        ) : (
          <option key={o.value} value={o.value}>{o.label}</option>
        )
      )}
    </select>
  );
}

/* ---------------- Segmented ---------------- */
export function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex p-1 rounded-xl bg-bg border border-line">
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button key={o.value} type="button" onClick={() => onChange(o.value)}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-sm font-medium transition ${active ? "text-white" : "text-dim hover:text-ink"}`}
            style={active ? { backgroundImage: "linear-gradient(135deg, rgb(var(--c-accent)), rgb(var(--c-accent2)))" } : undefined}>
            {o.icon}{o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- Stat tile ---------------- */
export function Stat({ icon, label, value, tone = "blue", delta }) {
  const tones = {
    blue: "bg-brand/12 text-brand", green: "bg-ok/12 text-ok", yellow: "bg-warn/12 text-warn",
    red: "bg-danger/12 text-danger", purple: "bg-brand/12 text-brand", slate: "bg-surface2 text-dim",
  };
  return (
    <Card className="card-hover">
      <div className="flex items-center justify-between">
        <div className={`w-9 h-9 grid place-items-center rounded-lg ${tones[tone]}`}>{icon}</div>
        {delta && <span className="text-[11px] font-semibold text-dim">{delta}</span>}
      </div>
      <p className="text-[26px] font-bold text-ink mt-3 leading-none">{value}</p>
      <p className="text-sm text-dim mt-1.5">{label}</p>
    </Card>
  );
}

/* ---------------- Modal ---------------- */
export function Modal({ open, onClose, title, children, footer, wide, size, closeOnBackdrop = true, closeOnEsc = true }) {
  useEffect(() => {
    const onEsc = (e) => e.key === "Escape" && closeOnEsc && onClose();
    if (open) window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose, closeOnEsc]);
  // Lock background scroll while the modal is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  if (!open) return null;
  // Render through a portal to <body> so the overlay sits above the whole app
  // (the page content lives inside an `isolate` stacking context, which would
  // otherwise clip the backdrop and leave the sidebar/header undimmed).
  return createPortal(
    <div className="fixed inset-0 z-[100] grid place-items-center p-4 bg-black/55 backdrop-blur-sm"
      onClick={closeOnBackdrop ? onClose : undefined}>
      <div className={`bg-surface border border-line2 rounded-2xl w-full ${size === "xl" ? "max-w-5xl" : wide ? "max-w-3xl" : "max-w-lg"} max-h-[90vh] overflow-auto animate-pop`}
        style={{ boxShadow: "var(--shadow)" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-line sticky top-0 bg-surface z-10">
          <h3 className="font-semibold text-ink">{title}</h3>
          <button onClick={onClose} className="w-7 h-7 grid place-items-center rounded-lg text-muted hover:text-ink hover:bg-surface2">
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-5 py-4 border-t border-line sticky bottom-0 bg-surface">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/* ---------------- Empty state ---------------- */
export function EmptyState({ icon = "📭", title, hint, action }) {
  return (
    <div className="text-center py-16">
      <div className="text-4xl mb-3">{icon}</div>
      <p className="text-ink font-medium">{title}</p>
      {hint && <p className="text-muted text-sm mt-1">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ---------------- Simple table (legacy helper) ---------------- */
export function Table({ columns, rows, renderRow, empty }) {
  if (!rows.length) return empty || <EmptyState title="Nothing here yet" />;
  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line bg-surface2/50">
            {columns.map((c) => <th key={c} className="th">{c}</th>)}
          </tr>
        </thead>
        <tbody>{rows.map(renderRow)}</tbody>
      </table>
    </div>
  );
}

export function ErrorText({ children }) {
  if (!children) return null;
  return <p className="text-danger text-sm mt-2">{children}</p>;
}

/* ---------------- Required-field validation helpers ---------------- */
// Returns an { field: "Label is required" } map for any empty required field.
// `fields` maps a value key to its human label, e.g. { name: "Project name" }.
export function validateRequired(values, fields) {
  const errors = {};
  for (const [key, label] of Object.entries(fields)) {
    const v = values?.[key];
    const empty = v == null || (typeof v === "string" && v.trim() === "") ||
      (Array.isArray(v) && v.length === 0);
    if (empty) errors[key] = `${label} is required`;
  }
  return errors;
}

// className for an input/textarea that should turn red when invalid.
export function inputCls(invalid) {
  return `input${invalid ? " border-danger focus:border-danger focus:ring-danger/20" : ""}`;
}

/* ---------------- Dropdown menu ---------------- */
export function Menu({ trigger, children, align = "right", width = "w-48" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <span onClick={() => setOpen((o) => !o)}>{trigger}</span>
      {open && (
        <div className={`absolute ${align === "right" ? "right-0" : "left-0"} top-[calc(100%+6px)] z-30 ${width} menu-pop`}
          onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
export function MenuItem({ children, onClick, danger }) {
  return (
    <div className={`menu-item ${danger ? "!text-danger hover:!bg-danger/15" : ""}`} onClick={onClick}>{children}</div>
  );
}
export function MenuLabel({ children }) {
  return <p className="px-2.5 py-1.5 text-[11px] uppercase tracking-wide text-muted font-semibold">{children}</p>;
}
export function MenuDivider() { return <div className="h-px bg-line my-1" />; }

/* ---------------- Toasts ---------------- */
const ToastCtx = createContext(null);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((toast) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, ...toast }]);
    setTimeout(() => remove(id), toast.duration || 3500);
  }, [remove]);
  const toast = {
    success: (title, msg) => push({ tone: "ok", title, msg }),
    error: (title, msg) => push({ tone: "danger", title, msg }),
    info: (title, msg) => push({ tone: "brand", title, msg }),
  };
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="fixed bottom-6 right-6 z-[60] space-y-2">
        {toasts.map((t) => (
          <div key={t.id} className="animate-toastIn flex items-start gap-3 rounded-xl border bg-surface px-4 py-3 text-sm min-w-[260px] max-w-sm"
            style={{ boxShadow: "var(--shadow)", borderColor: `rgb(var(--c-${t.tone === "ok" ? "ok" : t.tone === "danger" ? "danger" : "accent"}) / 0.35)` }}>
            <span className={`w-6 h-6 grid place-items-center rounded-full shrink-0 ${t.tone === "ok" ? "bg-ok/15 text-ok" : t.tone === "danger" ? "bg-danger/15 text-danger" : "bg-brand/15 text-brand"}`}>
              <Icon name={t.tone === "danger" ? "alert" : "check"} className="w-3.5 h-3.5" />
            </span>
            <div className="flex-1">
              <p className="font-medium text-ink">{t.title}</p>
              {t.msg && <p className="text-muted text-xs mt-0.5">{t.msg}</p>}
            </div>
            <button onClick={() => remove(t.id)} className="text-muted hover:text-ink"><Icon name="x" className="w-3.5 h-3.5" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------------- Confirm dialog (replaces window.confirm) ---------------- */
const ConfirmCtx = createContext(null);

// useConfirm() returns an async fn: `await confirm({ title, message, confirmText,
// cancelText, danger })` → resolves true (confirmed) or false (cancelled/closed).
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((opts = {}) => new Promise((resolve) => {
    resolver.current = resolve;
    setState({ title: "Are you sure?", message: "", confirmText: "Confirm", cancelText: "Cancel", danger: false, ...opts });
  }), []);

  const settle = useCallback((val) => { setState(null); const r = resolver.current; resolver.current = null; r?.(val); }, []);

  useEffect(() => {
    if (!state) return;
    const onEsc = (e) => { if (e.key === "Escape") settle(false); };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [state, settle]);

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && createPortal(
        <div className="fixed inset-0 z-[110] grid place-items-center p-4 bg-black/55 backdrop-blur-sm" onClick={() => settle(false)}>
          <div className="bg-surface border border-line2 rounded-2xl w-full max-w-md animate-pop" style={{ boxShadow: "var(--shadow)" }} onClick={(e) => e.stopPropagation()}>
            <div className="p-5 flex gap-3.5 items-start">
              <span className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${state.danger ? "bg-danger/12 text-danger" : "bg-brand/12 text-brand"}`}>
                <Icon name={state.icon || (state.danger ? "trash" : "alert")} className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold text-ink">{state.title}</h3>
                {state.message && <p className="text-sm text-dim mt-1 leading-relaxed">{state.message}</p>}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-line bg-surface2/40">
              <button className="btn-ghost" onClick={() => settle(false)}>{state.cancelText}</button>
              <button autoFocus onClick={() => settle(true)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium text-white ${state.danger ? "bg-danger hover:opacity-90" : "btn-primary"}`}>
                {state.confirmText}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </ConfirmCtx.Provider>
  );
}
export const useConfirm = () => useContext(ConfirmCtx);
