import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.jsx";
import { Menu, MenuLabel, EmptyState, Skeleton } from "./ui.jsx";
import { printTable } from "../utils/safeHtml.js";
import { stampedName } from "../utils/fileStamp.js";

/**
 * Universal data table — supports two modes:
 *
 *  • Client mode (default): pass `rows`; search/sort/pagination happen in-memory.
 *
 *  • Server mode: pass `fetcher(params) => { rows, total, filtered }` and
 *    `filterDeps` (array that, when changed, refetches and resets to page 1).
 *    params = { page, pageSize, sort, dir, q }. The table owns page/sort/search
 *    state, debounces the search, shows skeletons while fetching, and exports the
 *    full filtered set (not just the visible page).
 *
 * columns: [{ key, header, sortable?, render?(row), exportValue?(row), sortValue?(row),
 *             className?, headerClassName?, hideable?,
 *             headerSub? (a small second line under the header), exportHeader? (the export's title; default `header`) }]
 */
export default function DataTable({
  columns, rows = [], loading = false, getId = (r) => r._id ?? r.id,
  initialSort, pageSize: initialPageSize = 10, selectable = false, bulkActions,
  renderExpanded, renderCard, rowActions, exportName = "export",
  emptyTitle = "Nothing here yet", emptyHint, emptyIcon = "📭", toolbar, facets, onRowClick,
  fetcher, filterDeps, searchPlaceholder = "Global search…",
  pageSizes = [10, 25, 50, 100], // the "Rows per page" choices (optional)
  header, // optional: rendered inside the card above the toolbar (a title row, a stat strip)
  // Server mode: bump to refetch the current page in place — unlike a
  // `filterDeps` change, which resets to page 1 — e.g. after a row action.
  refreshKey,
  // Controlled sort (optional): pass `sort` ({ key, dir }) and `onSortChange`
  // and the table reads its order from the page — so a Sort box elsewhere on
  // the page and the column headers drive one value. Omit both and the table
  // keeps its own sort state, as every existing caller does.
  sort: sortProp, onSortChange,
  // Section headings (optional): `sectionKey(row)` names the section a row
  // belongs to and `renderSection(row)` draws its heading; a heading is
  // inserted wherever consecutive rows change section, so a table sorted by
  // that key reads as groups (project → repositories). Omit for no headings.
  sectionKey, renderSection,
}) {
  const isServer = typeof fetcher === "function";

  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [sortState, setSortState] = useState(initialSort || null);
  const sort = sortProp !== undefined ? sortProp : sortState;
  const setSort = (next) => {
    const value = typeof next === "function" ? next(sort) : next;
    if (sortProp === undefined) setSortState(value);
    onSortChange?.(value);
  };
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [selected, setSelected] = useState(new Set());
  const [expanded, setExpanded] = useState(new Set());
  const [hidden, setHidden] = useState(new Set());

  // Server-mode data + lifecycle.
  const [serverData, setServerData] = useState({ rows: [], total: 0, filtered: 0 });
  const [serverLoading, setServerLoading] = useState(isServer);
  const reqId = useRef(0);
  const filterKey = JSON.stringify(filterDeps ?? null);
  const lastSig = useRef(null); // what the last server fetch was for (see the fetch effect)

  const visibleCols = columns.filter((c) => !hidden.has(c.key));
  const cellText = (c, r) => (c.exportValue ? c.exportValue(r) : r[c.key]);
  const sortVal = (c, r) => (c.sortValue ? c.sortValue(r) : cellText(c, r));

  /* ---------- server mode: debounce search ---------- */
  useEffect(() => {
    if (!isServer) return;
    const t = setTimeout(() => setDebouncedQ(query), 300);
    return () => clearTimeout(t);
  }, [query, isServer]);

  /* ---------- server mode: reset to page 1 when filters/search/pageSize change ---------- */
  useEffect(() => {
    if (!isServer) return;
    setPage((p) => (p === 1 ? p : 1));
  }, [filterKey, debouncedQ, pageSize, isServer]);

  /* ---------- server mode: fetch ---------- */
  const fetchPage = async (over = {}) => {
    const p = {
      page, pageSize,
      sort: sort?.key || null,
      dir: sort?.dir || "desc",
      q: debouncedQ,
      ...over,
    };
    return fetcher(p);
  };

  useEffect(() => {
    if (!isServer) return;
    let cancelled = false;
    const id = ++reqId.current;
    // A refetch asked for through `refreshKey` alone is QUIET: the rows already
    // on screen stay there — and anything expanded under them stays mounted —
    // until the new page arrives. A row action must not flash the whole table
    // into skeletons and rebuild what the user had open. Every other trigger
    // (page, sort, search, filters) still shows the skeletons, because there the
    // old rows are the wrong rows.
    const sig = JSON.stringify([page, pageSize, sort?.key, sort?.dir, debouncedQ, filterKey]);
    const quiet = lastSig.current === sig;
    lastSig.current = sig;
    if (!quiet) setServerLoading(true);
    Promise.resolve(fetchPage())
      .then((res) => {
        if (cancelled || id !== reqId.current) return;
        setServerData({
          rows: res?.rows || [],
          total: res?.total || 0,
          filtered: res?.filtered ?? res?.total ?? (res?.rows?.length || 0),
        });
      })
      .catch(() => { if (!cancelled && id === reqId.current) setServerData({ rows: [], total: 0, filtered: 0 }); })
      .finally(() => { if (!cancelled && id === reqId.current) setServerLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isServer, page, pageSize, sort?.key, sort?.dir, debouncedQ, filterKey, refreshKey]);

  /* ---------- client mode: filter + sort in memory ---------- */
  const filtered = useMemo(() => {
    if (isServer) return serverData.rows;
    const q = query.trim().toLowerCase();
    let out = rows;
    if (q) {
      out = rows.filter((r) =>
        columns.some((c) => String(cellText(c, r) ?? "").toLowerCase().includes(q))
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        out = [...out].sort((a, b) => {
          const av = sortVal(col, a), bv = sortVal(col, b);
          const cmp = typeof av === "number" && typeof bv === "number"
            ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""));
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [isServer, serverData.rows, rows, query, sort, columns]);

  /* ---------- counts / page slice ---------- */
  const busy = isServer ? serverLoading : loading;
  const filteredCount = isServer ? serverData.filtered : filtered.length;
  const totalCount = isServer ? serverData.total : filtered.length;
  const totalPages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const curPage = isServer ? page : Math.min(page, totalPages);
  const pageRows = isServer ? serverData.rows : filtered.slice((curPage - 1) * pageSize, curPage * pageSize);
  const startIdx = filteredCount === 0 ? 0 : (curPage - 1) * pageSize + 1;
  const endIdx = Math.min(curPage * pageSize, filteredCount);

  const toggleSort = (c) => {
    if (!c.sortable) return;
    setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: "asc" }));
    if (isServer) setPage(1);
  };
  const toggleSel = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(getId(r)));
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s);
    if (allOnPage) pageRows.forEach((r) => n.delete(getId(r)));
    else if (isServer) pageRows.forEach((r) => n.add(getId(r)));   // page-scoped in server mode
    else filtered.forEach((r) => n.add(getId(r)));
    return n;
  });
  const toggleExpand = (id) => setExpanded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const clearSel = () => setSelected(new Set());

  /* ---------- exports (server mode pulls the full filtered set) ---------- */
  const getExportRows = async () => {
    if (!isServer) return filtered;
    if (filteredCount <= pageRows.length) return pageRows;
    try {
      const res = await fetchPage({ page: 1, pageSize: Math.min(filteredCount, 10000) });
      return res?.rows || pageRows;
    } catch { return pageRows; }
  };
  const rowsToMatrix = (data) => data.map((r) => visibleCols.map((c) => String(cellText(c, r) ?? "")));
  const headers = () => visibleCols.map((c) => c.exportHeader || c.header);
  // Stamped once per export, so the CSV, the Excel file and the printed title
  // of a single click all carry the same moment rather than ticking apart.
  const download = (name, type, content) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
  };
  const exportCSV = async () => {
    const esc = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const data = await getExportRows();
    const csv = [headers(), ...rowsToMatrix(data)].map((r) => r.map(esc).join(",")).join("\n");
    download(`${stampedName(exportName)}.csv`, "text/csv;charset=utf-8", csv);
  };
  const tableHTML = (data) => `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:12px">
    <thead><tr>${headers().map((h) => `<th style="background:#eee;text-align:left">${h}</th>`).join("")}</tr></thead>
    <tbody>${rowsToMatrix(data).map((r) => `<tr>${r.map((c) => `<td>${String(c).replace(/</g, "&lt;")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const exportExcel = async () => download(`${stampedName(exportName)}.xls`, "application/vnd.ms-excel", tableHTML(await getExportRows()));
  // The same table as the .xls export, built as DOM nodes in the print window:
  // every cell goes in through textContent, so a value is never read as markup.
  const printOrPdf = async (title) => {
    const data = await getExportRows();
    printTable(title, headers(), rowsToMatrix(data));
  };

  const SortIcon = ({ c }) => {
    if (!c.sortable) return null;
    const active = sort?.key === c.key;
    if (!active) return <Icon name="sortArrows" className="w-3.5 h-3.5 opacity-25 group-hover:opacity-50 transition" />;
    return (
      <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded bg-brand/15 text-brand">
        <Icon name={sort.dir === "asc" ? "chevronUp" : "chevronDown"} className="w-3 h-3" />
      </span>
    );
  };

  /* ---------- numeric page window for the footer ---------- */
  const pageWindow = useMemo(() => {
    const span = 5;
    let start = Math.max(1, curPage - 2);
    let end = Math.min(totalPages, start + span - 1);
    start = Math.max(1, end - span + 1);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  }, [curPage, totalPages]);

  const isEmpty = !busy && filteredCount === 0;
  const colCount = visibleCols.length + (selectable ? 1 : 0) + (renderExpanded ? 1 : 0) + (rowActions ? 1 : 0);

  return (
    <div className="card overflow-hidden" style={{ padding: 0 }}>
      <style>{`
        .dt-row:hover > td:first-child{box-shadow:inset 3px 0 0 0 rgb(var(--c-accent))}
      `}</style>
      {header}
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-3 border-b border-line">
        <div className="relative">
          <Icon name="search" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); if (!isServer) setPage(1); }}
            placeholder={searchPlaceholder} className="w-56 bg-surface2 border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-brand/60 focus:bg-surface transition" />
          {isServer && query && query !== debouncedQ && (
            <Icon name="refresh" className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-muted animate-spin" />
          )}
        </div>
        {toolbar}
        <div className="flex-1" />
        {/* columns */}
        <Menu width="w-56" trigger={
          <button className="text-sm px-2.5 py-1.5 rounded-lg bg-bg border border-line text-dim hover:text-ink inline-flex items-center gap-1.5">
            <Icon name="columns" className="w-4 h-4" /> Columns
          </button>
        }>
          <MenuLabel>Toggle columns</MenuLabel>
          {columns.filter((c) => c.hideable !== false).map((c) => (
            <label key={c.key} className="menu-item" onClick={(e) => e.stopPropagation()}>
              <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={!hidden.has(c.key)}
                onChange={() => setHidden((h) => { const n = new Set(h); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })} />
              {c.header}
            </label>
          ))}
        </Menu>
        {/* export */}
        <Menu width="w-44" trigger={
          <button className="text-sm px-2.5 py-1.5 rounded-lg bg-bg border border-line text-dim hover:text-ink inline-flex items-center gap-1.5">
            <Icon name="download" className="w-4 h-4" /> Export
          </button>
        }>
          <div className="menu-item" onClick={exportCSV}><Icon name="download" className="w-4 h-4" /> Export CSV</div>
          <div className="menu-item" onClick={exportExcel}><Icon name="download" className="w-4 h-4" /> Export Excel</div>
          <div className="menu-item" onClick={() => printOrPdf(stampedName(exportName))}><Icon name="printer" className="w-4 h-4" /> Export PDF</div>
          <div className="menu-item" onClick={() => printOrPdf(stampedName(exportName))}><Icon name="printer" className="w-4 h-4" /> Print</div>
        </Menu>
      </div>

      {/* facets row (severity chips, active filters, …) */}
      {facets && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-line bg-surface2/30">
          {facets}
        </div>
      )}

      {/* bulk bar */}
      {selectable && selected.size > 0 && (
        <div className="flex items-center justify-between px-3 py-2.5 bg-brand/8 border-b border-brand/20 text-sm">
          <span className="text-ink font-medium">
            {selected.size} selected
            {isServer && <span className="text-muted font-normal"> · of {filteredCount.toLocaleString()} filtered</span>}
          </span>
          <div className="flex items-center gap-2">
            <button onClick={clearSel} className="px-2.5 py-1 rounded-lg bg-surface2 border border-line text-dim text-xs hover:text-ink">Clear</button>
            {bulkActions && bulkActions([...selected], clearSel)}
          </div>
        </div>
      )}

      {/* desktop table */}
      <div className="overflow-auto max-h-[560px] hidden sm:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-surface2/95 backdrop-blur">
            <tr className="border-b border-line">
              {selectable && <th className="th w-10"><input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4 align-middle" checked={allOnPage} onChange={toggleAll} /></th>}
              {renderExpanded && <th className="th w-8" />}
              {visibleCols.map((c) => {
                const activeSort = sort?.key === c.key;
                return (
                  <th key={c.key} className={`th ${c.headerClassName || ""}`} title={c.headerTitle}>
                    {/* `headerTitle` (optional): the header's hover definition; `header` stays plain text for the export */}
                    <button onClick={() => toggleSort(c)}
                      className={`group inline-flex items-center gap-1.5 ${activeSort ? "text-brand font-semibold" : ""} ${c.sortable ? "hover:text-ink" : "cursor-default"}`}>
                      {c.header} <SortIcon c={c} />
                    </button>
                    {c.headerSub && <span className="block normal-case tracking-normal font-medium text-[10.5px] text-muted mt-0.5">{c.headerSub}</span>}
                  </th>
                );
              })}
              {rowActions && <th className="th w-10 sticky right-0 bg-surface2/95 backdrop-blur" />}
            </tr>
          </thead>
          <tbody>
            {busy && Array.from({ length: 6 }).map((_, i) => (
              <tr key={i} className="border-b border-line/60">
                {selectable && <td className="cell"><Skeleton className="w-4 h-4 rounded" /></td>}
                {renderExpanded && <td className="cell" />}
                {visibleCols.map((c) => <td key={c.key} className="cell"><Skeleton className="h-3 w-20" /></td>)}
                {rowActions && <td className="cell sticky right-0 bg-surface" />}
              </tr>
            ))}
            {!busy && pageRows.map((r, i) => {
              const id = getId(r); const isSel = selected.has(id); const isExp = expanded.has(id);
              const newSection = sectionKey && (i === 0 || sectionKey(pageRows[i - 1]) !== sectionKey(r));
              return (
                <Fragment key={id}>
                  {newSection && (
                    <tr className="border-b border-line/60">
                      <td colSpan={colCount} className="px-4 py-1.5 bg-surface2/60 text-[10px] uppercase tracking-wider font-bold text-muted">{renderSection ? renderSection(r) : sectionKey(r)}</td>
                    </tr>
                  )}
                  <tr onClick={() => onRowClick?.(r)}
                    className={`dt-row group/row border-b border-line/60 ${onRowClick ? "cursor-pointer" : ""} ${isSel ? "bg-brand/5" : "hover:bg-surface2/40"}`}>
                    {selectable && <td className="cell" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="accent-[rgb(var(--c-accent))] w-4 h-4 align-middle" checked={isSel} onChange={() => toggleSel(id)} /></td>}
                    {renderExpanded && (
                      <td className="cell" onClick={(e) => e.stopPropagation()}>
                        <button onClick={() => toggleExpand(id)} className="text-muted hover:text-ink">
                          <Icon name="chevronRight" className={`w-4 h-4 transition ${isExp ? "rotate-90" : ""}`} />
                        </button>
                      </td>
                    )}
                    {visibleCols.map((c) => <td key={c.key} className={`cell ${c.className || ""}`}>{c.render ? c.render(r) : cellText(c, r)}</td>)}
                    {rowActions && (
                      <td className="cell sticky right-0 bg-surface group-hover/row:bg-surface2 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)]" onClick={(e) => e.stopPropagation()}>
                        <div className="dt-acts">{rowActions(r)}</div>
                      </td>
                    )}
                  </tr>
                  {renderExpanded && isExp && (
                    <tr className="border-b border-line/60">
                      <td colSpan={colCount} className="px-12 py-3 bg-surface2/40 text-xs text-dim">
                        {renderExpanded(r)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {isEmpty && <EmptyState icon={emptyIcon} title={emptyTitle} hint={emptyHint} />}
      </div>

      {/* mobile cards */}
      <div className="sm:hidden divide-y divide-line">
        {busy && Array.from({ length: 4 }).map((_, i) => <div key={i} className="p-4"><Skeleton className="h-4 w-2/3 mb-2" /><Skeleton className="h-3 w-1/3" /></div>)}
        {!busy && pageRows.map((r) => (
          <div key={getId(r)} className="p-4" onClick={() => onRowClick?.(r)}>
            {renderCard ? renderCard(r) : visibleCols.slice(0, 3).map((c) => (
              <div key={c.key} className="flex justify-between gap-3 text-sm py-0.5">
                <span className="text-muted">{c.header}</span><span className="text-ink text-right">{c.render ? c.render(r) : cellText(c, r)}</span>
              </div>
            ))}
          </div>
        ))}
        {isEmpty && <EmptyState icon={emptyIcon} title={emptyTitle} hint={emptyHint} />}
      </div>

      {/* pagination */}
      {!isEmpty && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 border-t border-line text-sm">
          <div className="flex items-center gap-2 text-muted">
            <span>Rows per page</span>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
              className="bg-bg border border-line rounded-lg px-2 py-1 text-sm text-ink">
              {pageSizes.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <span className="hidden sm:inline">
              · Showing {startIdx.toLocaleString()}–{endIdx.toLocaleString()} of {filteredCount.toLocaleString()} filtered
              {isServer && totalCount > filteredCount && <span className="text-dim"> · {totalCount.toLocaleString()} total</span>}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button disabled={curPage === 1} onClick={() => setPage(1)} title="First"
              className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">«</button>
            <button disabled={curPage === 1} onClick={() => setPage(curPage - 1)} title="Previous"
              className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">‹</button>
            {pageWindow.map((n) => (
              <button key={n} onClick={() => setPage(n)}
                className={`min-w-8 h-8 px-2 grid place-items-center rounded-lg border text-sm ${n === curPage ? "bg-brand text-white border-brand" : "border-line text-muted hover:text-ink"}`}>{n}</button>
            ))}
            <button disabled={curPage === totalPages} onClick={() => setPage(curPage + 1)} title="Next"
              className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">›</button>
            <button disabled={curPage === totalPages} onClick={() => setPage(totalPages)} title="Last"
              className="w-8 h-8 grid place-items-center rounded-lg border border-line text-muted hover:text-ink disabled:opacity-40">»</button>
          </div>
        </div>
      )}
    </div>
  );
}
