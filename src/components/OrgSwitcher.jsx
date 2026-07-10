import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth.jsx";
import { Icon } from "./icons.jsx";

const COLORS = ["#6366f1", "#0d9488", "#db2777", "#d97706", "#2563eb", "#16a34a", "#9333ea", "#e11d48"];
const color = (n = "") => COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const mono = (n = "?") => (n.trim()[0] || "?").toUpperCase();

// Organization control. Super admins get the impersonation switcher (enter an org
// read-only / return to the Super Admin panel). Members who belong to MORE THAN ONE
// organization get a real org switcher so they can move between their orgs (each org
// has its own role/permissions). Members with a single org see nothing (locked to it).
export default function OrgSwitcher({ collapsed }) {
  const { user, organizations, activeOrg, switchOrg, isImpersonating, impersonatedOrg, startImpersonation, stopImpersonation } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  // --- Member with multiple organizations: a plain org switcher. ---
  if (!user?.isSuperAdmin) {
    if ((organizations?.length || 0) < 2) return null; // single-org member → locked, no switcher
    const active = organizations.find((o) => String(o._id) === String(activeOrg)) || organizations[0];
    return (
      <div ref={ref} className="px-3 py-2.5 border-b border-line relative">
        <button onClick={() => setOpen((o) => !o)}
          className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold transition border bg-surface2 border-line hover:border-line2">
          <span className="w-6 h-6 rounded-md grid place-items-center text-white text-[11px] font-bold shrink-0" style={{ background: color(active?.name || "?") }}>{mono(active?.name)}</span>
          <span className={`flex-1 truncate text-left text-ink ${collapsed ? "lg:hidden" : ""}`}>
            {active?.name || "Organization"}
            <span className="block text-[10px] font-medium text-muted -mt-0.5">{active?.isOwner ? "Owner" : active?.role || "Member"}</span>
          </span>
          <Icon name="chevronDown" className={`w-3.5 h-3.5 text-muted ${collapsed ? "lg:hidden" : ""}`} />
        </button>
        {open && (
          <div className="absolute left-3 right-3 mt-1 z-[60] bg-surface border border-line2 rounded-xl shadow-xl p-1.5 max-h-[340px] overflow-auto">
            <p className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">Your organizations</p>
            {organizations.map((o) => {
              const on = String(o._id) === String(active?._id);
              return (
                <button key={o._id} onClick={() => { setOpen(false); if (!on) switchOrg(o._id); }}
                  className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-sm hover:bg-surface2 ${on ? "bg-brand/10" : ""}`}>
                  <span className="w-6 h-6 rounded-md grid place-items-center text-white text-[11px] font-bold shrink-0" style={{ background: color(o.name) }}>{mono(o.name)}</span>
                  <span className="flex-1 truncate text-left text-ink">{o.name}
                    <span className="block text-[10px] font-medium text-muted -mt-0.5">{o.isOwner ? "Owner" : o.role || "Member"}</span>
                  </span>
                  {on && <Icon name="check" className="w-4 h-4 text-brand shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const label = isImpersonating ? impersonatedOrg?.name || "Organization" : "Super Admin";

  return (
    <div ref={ref} className="px-3 py-2.5 border-b border-line relative">
      <button onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-semibold transition border
          ${isImpersonating ? "bg-warn/10 border-warn/40 hover:border-warn/60" : "bg-surface2 border-line hover:border-line2"}`}>
        <span className="w-6 h-6 rounded-md grid place-items-center text-white text-[11px] font-bold shrink-0"
          style={{ background: isImpersonating ? color(label) : "#6366f1" }}>
          {isImpersonating ? mono(label) : <Icon name="shield" className="w-3.5 h-3.5" />}
        </span>
        <span className={`flex-1 truncate text-left text-ink ${collapsed ? "lg:hidden" : ""}`}>
          {label}
          {isImpersonating && <span className="block text-[10px] font-medium text-warn -mt-0.5">Impersonating</span>}
        </span>
        <Icon name="chevronDown" className={`w-3.5 h-3.5 text-muted ${collapsed ? "lg:hidden" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-3 right-3 mt-1 z-[60] bg-surface border border-line2 rounded-xl shadow-xl p-1.5 max-h-[340px] overflow-auto">
          <p className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-muted">View as</p>
          <button onClick={() => { setOpen(false); if (isImpersonating) stopImpersonation(); }}
            className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-sm hover:bg-surface2 ${!isImpersonating ? "bg-brand/10" : ""}`}>
            <span className="w-6 h-6 rounded-md grid place-items-center text-white text-[11px] font-bold shrink-0" style={{ background: "#6366f1" }}>
              <Icon name="shield" className="w-3.5 h-3.5" />
            </span>
            <span className="flex-1 truncate text-left text-ink">Super Admin panel</span>
            {!isImpersonating && <Icon name="check" className="w-4 h-4 text-brand" />}
          </button>

          <p className="px-2 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wide text-muted">Impersonate organization (read-only)</p>
          {organizations.filter((o) => !o.isDefault).map((o) => {
            const on = String(o._id) === String(impersonatedOrg?._id);
            return (
              <button key={o._id} onClick={() => { setOpen(false); if (!on) startImpersonation(o._id); }}
                className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-lg text-sm hover:bg-surface2 ${on ? "bg-brand/10" : ""}`}>
                <span className="w-6 h-6 rounded-md grid place-items-center text-white text-[11px] font-bold shrink-0" style={{ background: color(o.name) }}>{mono(o.name)}</span>
                <span className="flex-1 truncate text-left text-ink">{o.name}</span>
                {on && <Icon name="check" className="w-4 h-4 text-brand" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
