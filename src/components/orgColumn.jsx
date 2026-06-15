import { useState } from "react";
import { useAuth } from "../auth.jsx";

// Per-page Organization filter for super admins. List pages render an
// Organization dropdown that scopes the request via the `?organization=` query
// param; tenants never see it and never send it, so they stay scoped to their
// own org. When the filter is "all", rows span every tenant so the page surfaces
// an Organization column / tag to disambiguate ownership.
//
// Default scope for super admins is "All organizations" so they see the whole
// platform on every list page, and can narrow to a specific org (including their
// own Super Admin workspace) from the dropdown.
export function useOrgFilter() {
  const { user, organizations, isImpersonating } = useAuth();
  // While impersonating, the super admin is locked to one org (via x-org-id), so
  // the "All organizations" filter is hidden and no ?organization param is sent.
  const isSuper = !!user?.isSuperAdmin && !isImpersonating;
  const [org, setOrg] = useState("all"); // "all" | <orgId>
  return {
    isSuper,
    organizations: organizations || [],
    org,
    setOrg,
    showOrg: isSuper && org === "all", // show the Org column only in the all-orgs view
    orgParam: isSuper ? org : undefined, // query param (undefined for tenants)
  };
}

// FilterSelect options for the Organization dropdown.
export const orgFilterOptions = (orgs = []) => [
  { value: "all", label: "All organizations" },
  ...orgs.map((o) => ({ value: o._id, label: o.name })),
];

// Inline org chip for card-based pages (Projects, Repositories). Render it only
// when the all-orgs view is active.
export function OrgTag({ organization, className = "" }) {
  const name = organization?.name || "—";
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs text-dim ${className}`}>
      <span className="w-4 h-4 rounded grid place-items-center text-[9px] font-bold text-white shrink-0" style={{ background: "#475569" }}>
        {name.trim()[0]?.toUpperCase() || "?"}
      </span>
      {name}
    </span>
  );
}

// A DataTable column definition for the owning organization. Prepend it to a
// page's `columns` array only when the all-orgs view is active.
export const orgColumn = {
  key: "organization",
  header: "Organization",
  sortable: false,
  hideable: false,
  exportValue: (r) => r.organization?.name || "—",
  render: (r) => (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-5 h-5 rounded grid place-items-center text-[10px] font-bold text-white shrink-0" style={{ background: "#475569" }}>
        {(r.organization?.name || "?").trim()[0]?.toUpperCase()}
      </span>
      <span className="text-dim">{r.organization?.name || "—"}</span>
    </span>
  ),
};
