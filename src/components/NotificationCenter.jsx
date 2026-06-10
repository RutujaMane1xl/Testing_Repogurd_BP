import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Icon } from "./icons.jsx";
import { Spinner } from "./ui.jsx";

const dot = { info: "bg-brand", warn: "bg-warn", danger: "bg-danger" };

export default function NotificationCenter({ open, onClose, onChanged }) {
  const [items, setItems] = useState(null);

  const load = () => api.get("/notifications").then((d) => setItems(d.items)).catch(() => setItems([]));
  useEffect(() => { if (open) load(); }, [open]);

  const markAll = async () => { await api.post("/notifications/read-all"); load(); onChanged?.(); };
  const markOne = async (id) => { await api.patch(`/notifications/${id}/read`); load(); onChanged?.(); };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/40" onClick={onClose}>
      <div className="absolute right-0 top-0 h-full w-full max-w-sm bg-surface border-l border-line animate-slideIn flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 h-16 border-b border-line">
          <h3 className="font-semibold text-ink">Notifications</h3>
          <div className="flex items-center gap-3">
            <button onClick={markAll} className="text-xs text-brand hover:underline">Mark all read</button>
            <button onClick={onClose} className="w-8 h-8 grid place-items-center rounded-lg text-muted hover:text-ink hover:bg-surface2"><Icon name="x" className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3 space-y-2 text-sm">
          {items === null && <div className="grid place-items-center py-10 text-muted"><Spinner /></div>}
          {items && items.length === 0 && <p className="text-center text-muted py-10">No notifications.</p>}
          {items && items.map((n) => (
            <div key={n._id} onClick={() => !n.read && markOne(n._id)}
              className={`flex gap-3 p-3 rounded-lg cursor-pointer ${n.read ? "opacity-60 hover:bg-surface2/40" : "bg-surface2/60"}`}>
              <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${dot[n.severity] || "bg-muted"}`} />
              <div className="min-w-0">
                <p className="font-medium text-ink">{n.title}</p>
                {n.message && <p className="text-muted text-xs mt-0.5">{n.message}</p>}
                <p className="text-muted text-[11px] mt-1">{new Date(n.createdAt).toLocaleString()}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
