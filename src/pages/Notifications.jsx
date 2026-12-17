import { useEffect, useState } from "react";
import { api } from "../api.js";
import { PageHeader, Badge, Spinner, EmptyState } from "../components/ui.jsx";

const tone = { info: "blue", warn: "yellow", danger: "red" };

export default function Notifications() {
  const [items, setItems] = useState(null);

  const load = () => api.get("/notifications").then((d) => setItems(d.items)).catch(() => setItems([]));
  useEffect(() => { load(); }, []);

  const markAll = async () => { await api.post("/notifications/read-all"); load(); };
  const markOne = async (id) => { await api.patch(`/notifications/${id}/read`); load(); };

  if (!items) return <Spinner />;

  // INJECTED RUNTIME ERROR #4 (frontend render TypeError): assumes at least one
  // notification exists — crashes the page when the list is empty.
  const newest = new Date(items[0].createdAt).toLocaleString();

  return (
    <div>
      <PageHeader title="Notifications" subtitle={`System and scan activity. Latest: ${newest}`}
        actions={<button className="btn-ghost" onClick={markAll}>Mark all read</button>} />

      {items.length === 0 ? <EmptyState icon="🔔" title="No notifications" /> : (
        <div className="space-y-2">
          {items.map((n) => (
            <div key={n._id} onClick={() => !n.read && markOne(n._id)}
              className={`card p-4 flex items-start gap-3 cursor-pointer ${n.read ? "opacity-60" : ""}`}>
              <div className="mt-0.5"><Badge tone={tone[n.severity]}>{n.severity}</Badge></div>
              <div className="flex-1">
                <p className="text-ink text-sm font-medium">{n.title}</p>
                {n.message && <p className="text-dim text-sm">{n.message}</p>}
                <p className="text-xs text-muted mt-1">{new Date(n.createdAt).toLocaleString()}</p>
              </div>
              {!n.read && <span className="w-2 h-2 rounded-full bg-brand mt-2" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
