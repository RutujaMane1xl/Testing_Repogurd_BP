/** @type {import('tailwindcss').Config} */
const c = (v) => `rgb(var(${v}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        bg: c("--c-bg"),
        panel: c("--c-panel"),
        surface: c("--c-surface"),
        surface2: c("--c-surface2"),
        line: c("--c-line"),
        line2: c("--c-line2"),
        ink: c("--c-ink"),
        dim: c("--c-dim"),
        muted: c("--c-muted"),
        brand: { DEFAULT: c("--c-accent"), 600: c("--c-accent2") },
        accent: c("--c-accent2"), // legacy alias
        ok: c("--c-ok"),
        warn: c("--c-warn"),
        danger: c("--c-danger"),
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "Segoe UI", "sans-serif"],
        // Display face for the Reports page (headings and figures); falls back to the body face.
        display: ["Manrope", "Inter", "ui-sans-serif", "system-ui", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      boxShadow: {
        card: "0 1px 0 rgb(255 255 255 / 0.02) inset, 0 10px 30px -16px rgb(0 0 0 / 0.55)",
        pop: "var(--shadow)",
      },
      keyframes: {
        pop: { from: { opacity: 0, transform: "translateY(6px) scale(.98)" }, to: { opacity: 1, transform: "none" } },
        slideIn: { from: { transform: "translateX(100%)" }, to: { transform: "none" } },
        toastIn: { from: { opacity: 0, transform: "translateY(12px)" }, to: { opacity: 1, transform: "none" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
        spin: { to: { transform: "rotate(360deg)" } },
      },
      animation: {
        pop: "pop .16s ease both",
        slideIn: "slideIn .22s cubic-bezier(.2,.8,.2,1) both",
        toastIn: "toastIn .25s ease both",
      },
    },
  },
  plugins: [],
};
