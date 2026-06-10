import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";

// Curated country list: name, ISO code (for flag image), dial code, [minLen,maxLen] digits.
const COUNTRIES = [
  { name: "India", cc: "in", dial: "+91", len: [10, 10] },
  { name: "United States", cc: "us", dial: "+1", len: [10, 10] },
  { name: "United Kingdom", cc: "gb", dial: "+44", len: [10, 10] },
  { name: "United Arab Emirates", cc: "ae", dial: "+971", len: [9, 9] },
  { name: "Canada", cc: "ca", dial: "+1", len: [10, 10] },
  { name: "Australia", cc: "au", dial: "+61", len: [9, 9] },
  { name: "Singapore", cc: "sg", dial: "+65", len: [8, 8] },
  { name: "Saudi Arabia", cc: "sa", dial: "+966", len: [9, 9] },
  { name: "Germany", cc: "de", dial: "+49", len: [10, 11] },
  { name: "France", cc: "fr", dial: "+33", len: [9, 9] },
  { name: "Netherlands", cc: "nl", dial: "+31", len: [9, 9] },
  { name: "Spain", cc: "es", dial: "+34", len: [9, 9] },
  { name: "Italy", cc: "it", dial: "+39", len: [9, 11] },
  { name: "Ireland", cc: "ie", dial: "+353", len: [7, 9] },
  { name: "Switzerland", cc: "ch", dial: "+41", len: [9, 9] },
  { name: "Pakistan", cc: "pk", dial: "+92", len: [10, 10] },
  { name: "Bangladesh", cc: "bd", dial: "+880", len: [10, 10] },
  { name: "Nepal", cc: "np", dial: "+977", len: [10, 10] },
  { name: "Sri Lanka", cc: "lk", dial: "+94", len: [9, 9] },
  { name: "China", cc: "cn", dial: "+86", len: [11, 11] },
  { name: "Japan", cc: "jp", dial: "+81", len: [10, 10] },
  { name: "Indonesia", cc: "id", dial: "+62", len: [9, 12] },
  { name: "Malaysia", cc: "my", dial: "+60", len: [9, 10] },
  { name: "Philippines", cc: "ph", dial: "+63", len: [10, 10] },
  { name: "Brazil", cc: "br", dial: "+55", len: [10, 11] },
  { name: "Mexico", cc: "mx", dial: "+52", len: [10, 10] },
  { name: "South Africa", cc: "za", dial: "+27", len: [9, 9] },
  { name: "Nigeria", cc: "ng", dial: "+234", len: [10, 10] },
  { name: "New Zealand", cc: "nz", dial: "+64", len: [8, 10] },
];

const flagUrl = (cc) => `https://flagcdn.com/20x15/${cc}.png`;
const DEFAULT = COUNTRIES[0]; // India
const digitsOf = (s) => (s || "").replace(/\D/g, "");

function parse(value) {
  const v = (value || "").trim();
  if (v.startsWith("+")) {
    const matches = COUNTRIES.filter((c) => v.startsWith(c.dial)).sort((a, b) => b.dial.length - a.dial.length);
    if (matches[0]) return { country: matches[0], number: v.slice(matches[0].dial.length).trim() };
  }
  return { country: DEFAULT, number: v.replace(/^\+/, "") };
}

function validate(country, number) {
  const d = digitsOf(number);
  if (!d) return ""; // empty is allowed (phone optional)
  const [min, max] = country.len;
  const need = min === max ? `${min} digits` : `${min}–${max} digits`;
  if (d.length < min || d.length > max) return `Enter a valid ${country.name} mobile number (${need}).`;
  return "";
}

/**
 * Phone input with a flag + dial-code picker and per-country validation.
 * props: value, onChange(fullString), onValidityChange(bool)
 */
export default function PhoneInput({ value, onChange, onValidityChange }) {
  const init = useMemo(() => parse(value), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [country, setCountry] = useState(init.country);
  const [number, setNumber] = useState(init.number);
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);

  const error = validate(country, number);

  useEffect(() => { onValidityChange?.(!error); }, [error, onValidityChange]);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  const emit = (c, n) => onChange(digitsOf(n) ? `${c.dial} ${n.trim()}` : "");
  const pickCountry = (c) => { setCountry(c); setOpen(false); setQ(""); setTouched(true); emit(c, number); };
  const changeNumber = (e) => { const n = e.target.value.replace(/[^\d\s-]/g, ""); setNumber(n); setTouched(true); emit(country, n); };

  const filtered = COUNTRIES.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.dial.includes(q));
  const showError = touched && error;

  return (
    <div ref={ref}>
      <div className="relative">
        <div className="flex">
          <button type="button" onClick={() => setOpen((o) => !o)}
            className={`flex items-center gap-1.5 rounded-l-lg bg-bg border border-r-0 px-2.5 text-sm text-ink hover:bg-surface2 transition shrink-0 ${showError ? "border-danger" : "border-line"}`}
            style={{ paddingTop: "var(--ctrl-y)", paddingBottom: "var(--ctrl-y)" }}>
            <img src={flagUrl(country.cc)} alt={country.cc} width="20" height="15" className="rounded-[2px]" />
            <span className="text-dim">{country.dial}</span>
            <Icon name="chevronDown" className="w-3.5 h-3.5 text-muted" />
          </button>
          <input className={`input !rounded-l-none ${showError ? "!border-danger focus:!ring-danger/20 focus:!border-danger" : ""}`}
            type="tel" inputMode="tel" value={number} onChange={changeNumber} onBlur={() => setTouched(true)}
            placeholder="98765 43210" />
        </div>

        {open && (
          <div className="absolute z-30 left-0 top-[calc(100%+6px)] w-72 menu-pop max-h-72 overflow-hidden flex flex-col">
            <div className="p-2 border-b border-line">
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search country…"
                className="input !py-1.5 text-sm" onClick={(e) => e.stopPropagation()} />
            </div>
            <div className="overflow-auto p-1">
              {filtered.length === 0 && <p className="px-3 py-3 text-center text-muted text-sm">No match.</p>}
              {filtered.map((c) => (
                <button key={c.cc + c.dial} type="button" onClick={() => pickCountry(c)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left hover:bg-surface2 ${c.cc === country.cc && c.dial === country.dial ? "bg-brand/12" : ""}`}>
                  <img src={flagUrl(c.cc)} alt={c.cc} width="20" height="15" className="rounded-[2px] shrink-0" />
                  <span className="flex-1 text-ink truncate">{c.name}</span>
                  <span className="text-muted text-xs">{c.dial}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {showError && <p className="text-danger text-xs mt-1.5 flex items-center gap-1"><Icon name="alert" className="w-3.5 h-3.5" />{error}</p>}
    </div>
  );
}
