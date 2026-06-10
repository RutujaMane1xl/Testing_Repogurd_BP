import { useState } from "react";
import { Icon } from "./icons.jsx";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isEmail = (e) => EMAIL_RE.test(String(e || "").trim());

/**
 * Comma/Enter-separated email input that renders chips. Paste a whole
 * comma-separated list and it splits automatically. Invalid addresses are
 * shown in red so they can be fixed/removed before saving.
 *
 * props: value: string[], onChange(string[]), placeholder
 */
export default function EmailChips({ value = [], onChange, placeholder = "Type an email, then press , or Enter…" }) {
  const [draft, setDraft] = useState("");

  const addTokens = (text) => {
    const tokens = String(text).split(/[\s,;]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (!tokens.length) return;
    const next = [...value];
    for (const t of tokens) if (!next.includes(t)) next.push(t);
    onChange(next);
  };
  const commitDraft = () => { if (draft.trim()) { addTokens(draft); setDraft(""); } };
  const removeAt = (i) => onChange(value.filter((_, idx) => idx !== i));

  const onKeyDown = (e) => {
    if (["Enter", ",", ";", "Tab"].includes(e.key)) {
      if (draft.trim()) { e.preventDefault(); commitDraft(); }
    } else if (e.key === "Backspace" && !draft && value.length) {
      removeAt(value.length - 1);
    }
  };
  const onPaste = (e) => {
    const text = e.clipboardData.getData("text");
    if (/[,;\s]/.test(text)) { e.preventDefault(); addTokens(text); setDraft(""); }
  };

  return (
    <div
      onClick={(e) => e.currentTarget.querySelector("input")?.focus()}
      className="flex flex-wrap gap-2 items-center bg-surface2 border border-line rounded-xl p-2 min-h-[48px] cursor-text focus-within:border-brand/60 focus-within:bg-surface transition"
    >
      {value.map((em, i) => {
        const bad = !isEmail(em);
        return (
          <span key={em + i}
            title={bad ? "Not a valid email — fix or remove" : em}
            className={`inline-flex items-center gap-1.5 text-sm rounded-lg pl-1.5 pr-1.5 py-1 font-medium ${bad ? "bg-danger/10 text-danger" : "bg-brand/10 text-brand"}`}>
            <span className={`w-4 h-4 rounded-full grid place-items-center text-[9px] font-bold text-white ${bad ? "bg-danger" : "bg-brand"}`}>
              {bad ? "!" : (em[0] || "?").toUpperCase()}
            </span>
            {em}
            <button onClick={(e) => { e.stopPropagation(); removeAt(i); }} className="opacity-70 hover:opacity-100"><Icon name="x" className="w-3 h-3" /></button>
          </span>
        );
      })}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} onBlur={commitDraft}
        placeholder={value.length ? "" : placeholder}
        className="flex-1 min-w-[180px] bg-transparent outline-none text-sm text-ink placeholder:text-muted px-1 py-1" />
    </div>
  );
}
