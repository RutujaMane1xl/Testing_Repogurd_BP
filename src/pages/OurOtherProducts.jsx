import { useEffect, useMemo, useRef } from "react";
import { useAuth } from "../auth.jsx";
import { useTheme, ACCENTS } from "../theme.jsx";

/* ---------------------------------------------------------------------------
 * Our Other Products — embeds the shared products feed (themasterdashboard.com)
 * inside the app shell. The feed decides what each viewer sees from their email
 * DOMAIN (public vs in-house), so it's safe for every role. Cross-origin, so we
 * must TELL it our theme + accent (it can't read our stylesheet): once via the
 * URL (correct first paint, remounts on theme change via key), and again via
 * postMessage (repaints on toggle without reloading).
 * ------------------------------------------------------------------------- */

const EMBED_KEY = "ph_live_8a2ad56d365ef480610761682b243ce2e5fd";
const FEED_ORIGIN = "https://themasterdashboard.com";

export default function OurOtherProducts() {
  const { user, activeOrg } = useAuth();
  const { prefs } = useTheme();
  // The theme store only ever holds "light" | "dark" (no "system"), applied as
  // data-theme on <html> — so pass it straight through, never prefers-color-scheme.
  const theme = prefs.theme === "dark" ? "dark" : "light";
  const accent = (ACCENTS.find((a) => a.id === prefs.accent) || ACCENTS[0]).hex.replace("#", "");
  const frameRef = useRef(null);

  // Source URL — read the company from the authenticated session each render
  // (never hardcoded). email is the identifier that matters; company is an
  // optional second signal.
  const src = useMemo(() => {
    const p = new URLSearchParams({ key: EMBED_KEY, variant: "page", header: "none", theme, accent });
    if (user?.email) p.set("email", user.email);
    if (activeOrg) p.set("company", String(activeOrg));
    return `${FEED_ORIGIN}/embed/products?${p.toString()}`;
  }, [theme, accent, user?.email, activeOrg]);

  // Keep the (already-loaded) frame in sync when the app's theme/accent changes,
  // and answer the feed's "ready" announcement (it re-announces until answered).
  useEffect(() => {
    const send = () => frameRef.current?.contentWindow?.postMessage(
      { type: "md-products-theme", theme, accent }, FEED_ORIGIN
    );
    const onMessage = (e) => {
      if (e.origin === FEED_ORIGIN && e.data?.type === "md-products-ready") send();
    };
    window.addEventListener("message", onMessage);
    send(); // push current values immediately (covers a theme toggle on a live frame)
    return () => window.removeEventListener("message", onMessage);
  }, [theme, accent]);

  return (
    <div className="h-full flex flex-col">
      <div className="mb-4">
        <h1 className="text-[22px] font-bold text-ink tracking-tight">Our Other Products</h1>
        <p className="text-dim mt-1 text-sm">More tools from our team — the ones available to you appear below.</p>
      </div>
      {/* Fills the shell's content area via flexbox (not 100vh, which would create
          a double scrollbar inside <main>). key={theme} remounts for a correct
          first paint on theme change. header=none because we render our own title. */}
      <iframe
        id="our-products"
        ref={frameRef}
        key={theme}
        src={src}
        title="Our products"
        loading="lazy"
        className="flex-1 w-full min-h-0 border border-line rounded-xl bg-surface"
      />
    </div>
  );
}
