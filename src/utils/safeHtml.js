/* ---------------------------------------------------------------------------
 * Put HTML on the page without an HTML sink.
 *
 * Two jobs, both of them the same job: take a string of HTML that came from the
 * server (or from the rich-text editor itself) and put it on the page as DOM
 * nodes — parsed in an inert document, filtered down to the tags and attributes
 * the server's own sanitiser keeps, then appended. Nothing here assigns
 * raw HTML anywhere — no element property, no React raw-HTML prop, no writing
 * into a document stream — so a
 * value that carries `<script>`, `onerror=` or `javascript:` cannot become live
 * DOM even if it reached the browser unsanitised.
 *
 * The allow-list mirrors the editor's toolbar and the server's sanitiser
 * (RichText.jsx): bold, italic, headings, lists, link, quote, code block. Tags
 * outside it are dropped but their text is kept, so a stripped tag never loses
 * the author's words.
 * ------------------------------------------------------------------------- */

// tag → the attributes it may keep. Anything else is dropped.
const ALLOWED = {
  P: [], BR: [], DIV: [], SPAN: [],
  STRONG: [], B: [], EM: [], I: [], U: [], S: [], STRIKE: [],
  H1: [], H2: [], H3: [], H4: [], H5: [], H6: [],
  UL: [], OL: [], LI: [], BLOCKQUOTE: [], PRE: [], CODE: [], HR: [],
  A: ["href", "title", "target", "rel"],
  TABLE: [], THEAD: [], TBODY: [], TR: [], TD: [], TH: [],
};
const SAFE_LINK = /^(https?:|mailto:|tel:|#|\/)/i;
// dropped with their contents — the words inside a script or a style block are
// code, not the author’s text, and showing them would be noise.
const DROP_WHOLE = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "IFRAME", "OBJECT", "EMBED", "HEAD", "LINK", "META"]);

/** A DocumentFragment of `html`, keeping only the allowed tags and attributes. */
export function htmlToNodes(html, doc = document) {
  const frag = doc.createDocumentFragment();
  const source = String(html ?? "");
  if (!source) return frag;
  const parsed = new DOMParser().parseFromString(source, "text/html"); // inert: no scripts run, no resources load
  const copy = (from, to) => {
    for (const node of [...from.childNodes]) {
      if (node.nodeType === 3) { to.appendChild(doc.createTextNode(node.nodeValue)); continue; } // text
      if (node.nodeType !== 1) continue; // comments and the rest are dropped
      if (DROP_WHOLE.has(node.tagName)) continue; // script/style and friends: contents go too
      const keep = ALLOWED[node.tagName];
      if (!keep) { copy(node, to); continue; } // unknown tag: keep the words, drop the wrapper
      const el = doc.createElement(node.tagName.toLowerCase());
      for (const name of keep) {
        const v = node.getAttribute(name);
        if (v == null) continue;
        if (name === "href" && !SAFE_LINK.test(v.trim())) continue; // javascript:, data:, vbscript:
        el.setAttribute(name, v);
      }
      if (el.tagName === "A" && el.getAttribute("target") === "_blank") el.setAttribute("rel", "noopener noreferrer");
      copy(node, el);
      to.appendChild(el);
    }
  };
  copy(parsed.body, frag);
  return frag;
}

/** Replace `el`'s children with `html` as filtered nodes — the safe stand-in for assigning raw HTML to an element. */
export function setHtml(el, html) {
  if (!el) return;
  el.replaceChildren(htmlToNodes(html, el.ownerDocument || document));
}

/**
 * The print/PDF table, built as nodes in the print window's own document —
 * the same table the .xls export writes as a string, with every cell set
 * through `textContent` so a value can never be read as markup.
 */
export function buildPrintTable(doc, headers, matrix) {
  const table = doc.createElement("table");
  table.setAttribute("border", "1");
  table.setAttribute("cellspacing", "0");
  table.setAttribute("cellpadding", "6");
  table.style.cssText = "border-collapse:collapse;font-family:sans-serif;font-size:12px";
  const thead = doc.createElement("thead");
  const hr = doc.createElement("tr");
  for (const h of headers) {
    const th = doc.createElement("th");
    th.style.cssText = "background:#eee;text-align:left";
    th.textContent = String(h ?? "");
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  const tbody = doc.createElement("tbody");
  for (const row of matrix) {
    const tr = doc.createElement("tr");
    for (const cell of row) {
      const td = doc.createElement("td");
      td.textContent = String(cell ?? "");
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  return table;
}

/** Open a print window for `title` and fill it with one table; returns false when the popup was blocked. */
export function printTable(title, headers, matrix) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.title = title;
  const heading = w.document.createElement("h3");
  heading.textContent = title;
  w.document.body.append(heading, buildPrintTable(w.document, headers, matrix));
  w.focus();
  setTimeout(() => w.print(), 250);
  return true;
}
