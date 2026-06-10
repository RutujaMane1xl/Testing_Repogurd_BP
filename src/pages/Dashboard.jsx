import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { PageHeader, Card, Badge, Spinner, EmptyState, Stat } from "../components/ui.jsx";
import { Icon } from "../components/icons.jsx";

const STAT_CARDS = [
  { key: "projects", label: "Projects", icon: "projects", tone: "blue" },
  { key: "repositories", label: "Repositories", icon: "repo", tone: "purple" },
  { key: "activeSchedules", label: "Active Schedules", icon: "schedule", tone: "green" },
  { key: "runningScans", label: "Running Scans", icon: "scan", tone: "yellow" },
  { key: "openBugs", label: "Open Bugs", icon: "bug", tone: "red" },
  { key: "criticalBugs", label: "Critical Bugs", icon: "alert", tone: "red" },
];
const statusTone = { completed: "green", running: "blue", queued: "yellow", failed: "red" };

export default function Dashboard() {
  const [data, setData] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.get("/dashboard").then(setData).catch(() => setData({ stats: {}, recentScans: [] }));
  }, []);

  if (!data) return <div className="grid place-items-center py-20 text-muted"><Spinner className="w-6 h-6" /></div>;

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Platform overview and recent activity." />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
        {STAT_CARDS.map((c) => (
          <Stat key={c.key} icon={<Icon name={c.icon} className="w-[18px] h-[18px]" />} label={c.label} value={data.stats[c.key] ?? 0} tone={c.tone} />
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <Icon name="activity" className="w-4 h-4 text-muted" />
        <h2 className="text-sm font-semibold text-dim">Recent scans</h2>
      </div>

      {data.recentScans?.length ? (
        <Card pad={false} className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead>
              <tr className="border-b border-line bg-surface2/50">
                <th className="th">Repository</th><th className="th">Type</th><th className="th">Trigger</th>
                <th className="th">Findings</th><th className="th">Status</th><th className="th">When</th>
              </tr>
            </thead>
            <tbody>
              {data.recentScans.map((s) => (
                <tr key={s._id} onClick={() => navigate("/scans")} className="border-b border-line/60 last:border-0 hover:bg-surface2/40 cursor-pointer">
                  <td className="cell text-ink font-medium">{s.repository?.name || "—"}</td>
                  <td className="cell capitalize text-dim">{s.scanType}</td>
                  <td className="cell capitalize text-muted">{s.trigger}</td>
                  <td className="cell text-ink">{s.findingsCount}</td>
                  <td className="cell"><Badge tone={statusTone[s.status]} dot>{s.status}</Badge></td>
                  <td className="cell text-muted">{new Date(s.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card><EmptyState icon="⟳" title="No scans yet" hint="Run a scan from a repository to see activity here." /></Card>
      )}
    </div>
  );
}
