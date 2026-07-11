import { useEffect, useState } from "react";

// Live date-time pill for the top header (Option A): a pulsing "live" dot, the
// current time (24h, tabular) and the short date. Updates every second; ticker
// is cleaned up on unmount. Hidden on very small screens to save header space.
export default function HeaderClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const time = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const date = now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

  return (
    <div className="hidden sm:inline-flex items-center gap-2 bg-surface border border-line rounded-full pl-2.5 pr-3 h-9 shrink-0"
      title={now.toLocaleString()} aria-label={`${date}, ${time}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-ok animate-pulse" aria-hidden="true" />
      <span className="text-[13px] font-medium text-ink tabular-nums tracking-wide">{time}</span>
      <span className="w-[3px] h-[3px] rounded-full bg-line2" aria-hidden="true" />
      <span className="text-xs text-dim whitespace-nowrap">{date}</span>
    </div>
  );
}
