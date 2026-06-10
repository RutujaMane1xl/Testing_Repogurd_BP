import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

/**
 * Premium styled filter dropdown (replaces native <select> in toolbars).
 * props: value, onChange, options [{value,label}], icon?, defaultValue (=="" considered inactive)
 */
export default function FilterSelect({ value, onChange, options, icon, width = "min-w-[150px]" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", f);
    return () => document.removeEventListener("click", f);
  }, []);
  const current = options.find((o) => o.value === value) || options[0];
  const active = value !== "" && value != null;

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-sm transition ${active ? "border-brand bg-brand/8 text-ink" : "border-line bg-surface text-dim hover:border-line2 hover:text-ink"}`}>
        {icon && <Icon name={icon} className="w-4 h-4 text-muted" />}
        <span className="truncate max-w-[140px]">{current?.label}</span>
        <Icon name="chevronDown" className="w-3.5 h-3.5 opacity-50" />
      </button>
      {open && (
        <div className={`absolute left-0 top-[calc(100%+6px)] z-30 ${width} menu-pop max-h-72 overflow-auto`}>
          {options.map((o) => (
            <button key={o.value} type="button" onClick={() => { onChange(o.value); setOpen(false); }}
              className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-sm text-left ${o.value === value ? "bg-brand/12 text-ink" : "text-dim hover:bg-surface2"}`}>
              <span className="truncate">{o.label}</span>
              {o.value === value && <Icon name="check" className="w-3.5 h-3.5 text-brand shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
