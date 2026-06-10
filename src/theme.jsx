import { createContext, useContext, useEffect, useState } from "react";

export const ACCENTS = [
  { id: "indigo", c: "99 102 241", c2: "79 70 229", hex: "#6366f1" },
  { id: "blue", c: "59 130 246", c2: "37 99 235", hex: "#3b82f6" },
  { id: "violet", c: "139 92 246", c2: "124 58 237", hex: "#8b5cf6" },
  { id: "emerald", c: "16 185 129", c2: "5 150 105", hex: "#10b981" },
  { id: "rose", c: "244 63 94", c2: "225 29 72", hex: "#f43f5e" },
  { id: "amber", c: "245 158 11", c2: "217 119 6", hex: "#f59e0b" },
];

const DEFAULTS = { theme: "dark", accent: "indigo", font: "md", density: "comfortable" };

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("awt_prefs") || "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

const ThemeCtx = createContext(null);

export function ThemeProvider({ children }) {
  const [prefs, setPrefs] = useState(load);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", prefs.theme);
    root.setAttribute("data-font", prefs.font);
    root.setAttribute("data-density", prefs.density);
    const a = ACCENTS.find((x) => x.id === prefs.accent) || ACCENTS[0];
    root.style.setProperty("--c-accent", a.c);
    root.style.setProperty("--c-accent2", a.c2);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", prefs.theme === "dark" ? "#0a0b0e" : "#ffffff");
    localStorage.setItem("awt_prefs", JSON.stringify(prefs));
  }, [prefs]);

  const set = (patch) => setPrefs((p) => ({ ...p, ...patch }));
  const toggleTheme = () => set({ theme: prefs.theme === "dark" ? "light" : "dark" });

  return (
    <ThemeCtx.Provider value={{ prefs, set, toggleTheme, accents: ACCENTS }}>
      {children}
    </ThemeCtx.Provider>
  );
}

export const useTheme = () => useContext(ThemeCtx);
