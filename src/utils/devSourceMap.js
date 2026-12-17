// error-hub-integration@1.2.0 (source maps, phase 1) — DEVELOPMENT ONLY.
//
// In `vite dev` the browser runs transformed modules (JSX compiled, imports
// rewritten), so a stack line like `Notifications.jsx?t=…:42:36` is line 42 of
// the TRANSFORMED file — the bug is on line 20 of the real one. Vite puts a
// source map inside every module it serves; this reads it and rewrites each
// frame to the real file, line and column before the report is sent.
//
// Loaded only through `import.meta.env.DEV && import("./devSourceMap.js")`, so
// production bundles never contain it (production uses hidden maps uploaded to
// Error Hub — phase 2). No dependency: a small Source Map v3 decoder.
// Pure functions + an injected `fetchText`, so it is unit-tested in Node.

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_VALUE = Object.fromEntries([...B64].map((c, i) => [c, i]));

/** Source Map v3 `mappings` → per generated line, segments [genCol, srcIndex, srcLine, srcCol, nameIndex?] (all 0-based). */
export function decodeMappings(mappings) {
  const lines = [];
  let srcIndex = 0, srcLine = 0, srcCol = 0, nameIndex = 0;
  for (const lineText of String(mappings || "").split(";")) {
    const segs = [];
    let genCol = 0;
    for (const segText of lineText.split(",")) {
      if (!segText) continue;
      const v = [];
      let value = 0, shift = 0;
      for (const ch of segText) {
        const d = B64_VALUE[ch];
        if (d === undefined) return lines; // not a valid map: stop, never throw
        value += (d & 31) << shift;
        if (d & 32) { shift += 5; continue; }
        v.push(value & 1 ? -(value >>> 1) : value >>> 1);
        value = 0; shift = 0;
      }
      genCol += v[0];
      if (v.length >= 4) {
        srcIndex += v[1]; srcLine += v[2]; srcCol += v[3];
        const seg = [genCol, srcIndex, srcLine, srcCol];
        if (v.length >= 5) { nameIndex += v[4]; seg.push(nameIndex); }
        segs.push(seg);
      }
    }
    lines.push(segs);
  }
  return lines;
}

/** The inline map at the end of a module Vite served (`//# sourceMappingURL=data:…;base64,…`), or null. */
export function inlineMapOf(code) {
  const m = /\/\/[#@] sourceMappingURL=data:application\/json;(?:charset=utf-?8;)?base64,([A-Za-z0-9+/=]+)\s*$/.exec(String(code || ""));
  if (!m) return null;
  try {
    const json = typeof atob === "function" ? decodeURIComponent(escape(atob(m[1]))) : Buffer.from(m[1], "base64").toString("utf8");
    const map = JSON.parse(json);
    return map && map.version === 3 && typeof map.mappings === "string" ? map : null;
  } catch {
    return null;
  }
}

/**
 * Generated position (1-based line, 1-based column, as in a stack trace) → the
 * original { source, line, column (1-based), name } or null.
 */
export function originalPosition(map, decoded, line, column) {
  const segs = decoded[line - 1];
  if (!segs || !segs.length) return null;
  const col0 = Math.max(0, column - 1);
  let best = null;
  for (const s of segs) { if (s[0] <= col0) best = s; else break; }
  best = best || segs[0];
  const source = map.sources?.[best[1]];
  if (source == null) return null;
  return { source, line: best[2] + 1, column: best[3] + 1, name: best.length > 4 ? map.names?.[best[4]] : undefined };
}

// A frame in a module of THIS app served by the dev server: "/src/…" or "/@fs/…" — not Vite's prebundled deps.
const FRAME = /(https?:\/\/[^\s()]+?)(\?[^\s():]*)?:(\d+):(\d+)/g;
const isAppModule = (url) => { try { const u = new URL(url); return /^\/(src|@fs)\//.test(u.pathname) && !/\/node_modules\/|\/\.vite\//.test(u.pathname); } catch { return false; } };

/**
 * Rewrite every app frame of a stack to its original file:line:column.
 * fetchText(url) → Promise<string> (the module's code); cache: Map url → { map, decoded } | null.
 * Returns { stack, mapped } — mapped = how many frames changed. Never throws;
 * a frame that can't be mapped is kept exactly as it was.
 */
export async function mapStack(stack, fetchText, cache = new Map()) {
  const text = String(stack || "");
  const hits = [...text.matchAll(FRAME)].filter((m) => isAppModule(m[1]));
  if (!hits.length) return { stack: text, mapped: 0 };
  const urls = [...new Set(hits.map((m) => m[1] + (m[2] || "")))];
  await Promise.all(urls.map(async (url) => {
    if (cache.has(url)) return;
    try {
      const map = inlineMapOf(await fetchText(url));
      cache.set(url, map ? { map, decoded: decodeMappings(map.mappings) } : null);
    } catch {
      cache.set(url, null);
    }
  }));
  let mapped = 0;
  const out = text.replace(FRAME, (whole, base, query, line, col) => {
    if (!isAppModule(base)) return whole;
    const entry = cache.get(base + (query || ""));
    if (!entry) return whole;
    const pos = originalPosition(entry.map, entry.decoded, Number(line), Number(col));
    if (!pos) return whole;
    let file = base;
    try { file = new URL(pos.source, base).href; } catch { /* keep the module URL */ }
    mapped += 1;
    return `${file}:${pos.line}:${pos.column}`;
  });
  return { stack: out, mapped };
}
