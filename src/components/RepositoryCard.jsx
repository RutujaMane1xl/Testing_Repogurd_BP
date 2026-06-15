import { Badge } from "./ui.jsx";
import { Icon } from "./icons.jsx";
import { OrgTag } from "./orgColumn.jsx";

const statusTone = { connected: "green", disconnected: "slate", error: "red" };

/**
 * props: repo, can(perm), busy, showProject, showOrg,
 *        onScan, onVerify, onDisconnect, onEdit, onDelete
 */
export default function RepositoryCard({ repo, can, busy, showProject, showOrg, onScan, onVerify, onDisconnect, onEdit, onDelete }) {
  return (
    <div className="card card-hover p-5 flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 shrink-0 grid place-items-center rounded-lg bg-surface2 text-dim">
            <Icon name="repo" className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-ink truncate">{repo.name}</h3>
            {showProject && <p className="text-xs text-muted truncate">{repo.project?.name}</p>}
          </div>
        </div>
        <Badge tone={statusTone[repo.status]}>{repo.status}</Badge>
      </div>

      {showOrg && <div className="mt-3"><OrgTag organization={repo.organization} /></div>}

      <div className="mt-4 space-y-2 text-xs text-dim flex-1">
        <p className="font-mono break-all text-dim">{repo.url}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface2 capitalize">
            <Icon name="repo" className="w-3 h-3" /> {repo.provider}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface2">{repo.branch}</span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${repo.visibility === "private" ? "bg-warn/15 text-warn" : "bg-ok/15 text-ok"}`}>
            <Icon name={repo.visibility === "private" ? "lock" : "globe"} className="w-3 h-3" /> {repo.visibility}
          </span>
        </div>
        <div className="flex items-center justify-between pt-1">
          <span>Last scan: {repo.lastScanAt ? new Date(repo.lastScanAt).toLocaleDateString() : "never"}</span>
          <span className="text-dim font-semibold">{repo.lastFindingsCount} findings</span>
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-line flex items-center gap-2">
        {can("run:scans") && (
          <button className="btn-primary !px-3 !py-1.5 text-xs flex-1" disabled={busy} onClick={() => onScan(repo)}>
            <Icon name="play" className="w-3.5 h-3.5" /> Run Scan
          </button>
        )}
        {can("edit:repositories") && (
          <>
            <button title="Verify connection" className="btn-ghost !px-2.5 !py-1.5" disabled={busy} onClick={() => onVerify(repo)}>
              <Icon name="check" className="w-4 h-4" />
            </button>
            <button title="Disconnect" className="btn-ghost !px-2.5 !py-1.5" disabled={busy} onClick={() => onDisconnect(repo)}>
              <Icon name="link" className="w-4 h-4" />
            </button>
            <button title="Edit" className="btn-ghost !px-2.5 !py-1.5" onClick={() => onEdit(repo)}>
              <Icon name="settings" className="w-4 h-4" />
            </button>
          </>
        )}
        {can("delete:repositories") && (
          <button title="Delete" className="btn-danger !px-2.5 !py-1.5" disabled={busy} onClick={() => onDelete(repo)}>
            <Icon name="trash" className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
