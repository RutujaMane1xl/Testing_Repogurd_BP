import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { setHtml } from "../utils/safeHtml.js";

/* ---------------------------------------------------------------------------
 * Minimal rich-text editor — no dependency, on purpose (the frontend has three
 * runtime packages and we are not adding a fourth for this).
 *
 * The toolbar is deliberately limited to exactly what the server's sanitiser
 * keeps: bold, italic, h2/h3, lists, link, quote, code block. There is no
 * colour, font or size control, because those would be stripped on write and
 * the user would watch their formatting vanish.
 *
 * Whatever this produces is still untrusted — the server sanitises on write and
 * that is the real control. This is a convenience for the author.
 * ------------------------------------------------------------------------- */

const EDITOR_STYLE = `
.rt-wrap{ border:1px solid rgb(var(--c-line)); border-radius:12px; overflow:hidden; background:rgb(var(--c-surface2)); }
.rt-wrap.focus{ border-color: rgb(var(--c-accent) / .6); box-shadow: 0 0 0 3px rgb(var(--c-accent) / .12); }
.rt-wrap.invalid{ border-color: rgb(var(--c-danger) / .7); }
.rt-tools{ display:flex; align-items:center; gap:2px; padding:6px 8px; border-bottom:1px solid rgb(var(--c-line)); background:rgb(var(--c-surface)); flex-wrap:wrap; }
.rt-sep{ width:1px; height:18px; background:rgb(var(--c-line)); margin:0 4px; }
.rt-body{ padding:12px 14px; min-height:150px; max-height:420px; overflow:auto; font-size:13.5px; line-height:1.6; color:rgb(var(--c-ink)); outline:none; }
.rt-body:empty::before{ content:attr(data-placeholder); color:rgb(var(--c-muted)); pointer-events:none; }
.rt-body p{ margin:0 0 8px; }
.rt-body h2{ font-size:17px; font-weight:700; margin:12px 0 6px; }
.rt-body h3{ font-size:15px; font-weight:700; margin:10px 0 6px; }
.rt-body ul,.rt-body ol{ margin:0 0 8px; padding-left:22px; }
.rt-body li{ margin-bottom:3px; }
.rt-body blockquote{ margin:0 0 8px; padding:4px 0 4px 12px; border-left:3px solid rgb(var(--c-line2)); color:rgb(var(--c-dim)); }
.rt-body pre{ margin:0 0 8px; padding:9px 11px; border-radius:8px; background:rgb(var(--c-bg)); border:1px solid rgb(var(--c-line)); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; white-space:pre-wrap; }
.rt-body a{ color:rgb(var(--c-accent)); text-decoration:underline; }
.rt-foot{ display:flex; align-items:center; gap:10px; padding:6px 12px; border-top:1px solid rgb(var(--c-line)); background:rgb(var(--c-surface)); font-size:11px; color:rgb(var(--c-muted)); }
`;

const TOOLS = [
  { cmd: "bold", label: "B", title: "Bold", bold: true },
  { cmd: "italic", label: "I", title: "Italic", italic: true },
  { sep: true },
  { cmd: "formatBlock", arg: "h2", label: "H2", title: "Heading" },
  { cmd: "formatBlock", arg: "h3", label: "H3", title: "Subheading" },
  { sep: true },
  { cmd: "insertUnorderedList", icon: "menu", title: "Bullet list" },
  { cmd: "insertOrderedList", icon: "columns", title: "Numbered list" },
  { sep: true },
  { cmd: "link", icon: "link", title: "Insert link" },
  { cmd: "formatBlock", arg: "blockquote", label: "“", title: "Quote" },
  { cmd: "formatBlock", arg: "pre", icon: "braces", title: "Code block" },
];

export default function RichText({
  value = "",
  onChange,
  placeholder = "Write here…",
  invalid = false,
  maxBytes = 64 * 1024,
  disabled = false,
}) {
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  const [bytes, setBytes] = useState(0);

  // Write the incoming value in only when it differs, so the caret is not reset
  // on every keystroke (a controlled contentEditable would otherwise jump).
  // `written` remembers what we last put in or read out, so the value coming
  // back from the parent after a keystroke is not written over the caret.
  // setHtml() parses in an inert document and keeps only the tags the server's
  // sanitiser keeps — the editor never parses a value as live HTML.
  const written = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || value === written.current) return;
    if (value === el.innerHTML) { written.current = value; return; }
    setHtml(el, value || "");
    written.current = value;
  }, [value]);

  const emit = () => {
    const html = ref.current?.innerHTML || "";
    written.current = html;
    setBytes(new Blob([html]).size);
    onChange?.(html);
  };

  const exec = (tool) => {
    if (disabled) return;
    ref.current?.focus();
    if (tool.cmd === "link") {
      const url = window.prompt("Link URL (http:// or https://)");
      if (!url) return;
      // Only schemes the server keeps — anything else is silently dropped there,
      // so refuse it here where we can explain why.
      if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) {
        window.alert("Links must start with http://, https:// or mailto:");
        return;
      }
      document.execCommand("createLink", false, url);
    } else if (tool.cmd === "formatBlock") {
      document.execCommand("formatBlock", false, tool.arg);
    } else {
      document.execCommand(tool.cmd, false, null);
    }
    emit();
  };

  // Paste as plain text. Pasting from a word processor otherwise drops in spans,
  // styles and comments that the server strips anyway — the user would watch
  // their formatting disappear on save.
  const onPaste = (e) => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData("text/plain");
    document.execCommand("insertText", false, text);
    emit();
  };

  const over = bytes > maxBytes;

  return (
    <div className={`rt-wrap${focused ? " focus" : ""}${invalid || over ? " invalid" : ""}`}>
      <style>{EDITOR_STYLE}</style>
      <div className="rt-tools">
        {TOOLS.map((t, i) =>
          t.sep ? (
            <span key={i} className="rt-sep" />
          ) : (
            <button
              key={i}
              type="button"
              title={t.title}
              aria-label={t.title}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()} /* keep the selection */
              onClick={() => exec(t)}
              className="w-7 h-7 grid place-items-center rounded-md text-dim hover:text-ink hover:bg-surface2 disabled:opacity-40"
            >
              {t.icon ? (
                <Icon name={t.icon} className="w-3.5 h-3.5" />
              ) : (
                <span className={`text-[12px] ${t.bold ? "font-extrabold" : ""} ${t.italic ? "italic font-serif" : "font-bold"}`}>{t.label}</span>
              )}
            </button>
          )
        )}
      </div>

      <div
        ref={ref}
        className="rt-body"
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={() => { setFocused(false); emit(); }}
        onFocus={() => setFocused(true)}
        onPaste={onPaste}
      />

      <div className="rt-foot">
        <span>Formatting is limited to what is stored safely</span>
        <span className={`ml-auto ${over ? "text-danger font-bold" : ""}`}>
          {(bytes / 1024).toFixed(1)} / {Math.floor(maxBytes / 1024)} KB
        </span>
      </div>
    </div>
  );
}

/**
 * Render sanitised HTML that came back from the server.
 *
 * This is the ONLY place the app unescapes server content, and it is only ever
 * given `descriptionHtml` / `bodyHtml` — fields the server sanitised on write.
 * Never pass a title or any other field through here.
 */
export function RichTextView({ html, className = "" }) {
  // The HTML is put in as filtered DOM nodes (utils/safeHtml.js) rather than
  // handed to React as raw markup, so a field that escaped the server's
  // sanitiser still cannot run.
  const ref = useRef(null);
  useEffect(() => { setHtml(ref.current, html || ""); }, [html]);
  if (!html) return null;
  return (
    <div className={`rt-body ${className}`} style={{ padding: 0, minHeight: 0 }}>
      <style>{EDITOR_STYLE}</style>
      <div ref={ref} />
    </div>
  );
}
