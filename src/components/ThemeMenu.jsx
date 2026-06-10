import { useTheme } from "../theme.jsx";
import { Menu, MenuLabel } from "./ui.jsx";
import { Icon } from "./icons.jsx";

export default function ThemeMenu() {
  const { prefs, set, accents } = useTheme();
  const seg = (val, cur, onClick, label) => (
    <button onClick={onClick}
      className={`flex-1 px-2 py-1.5 rounded-md text-xs font-medium transition ${cur === val ? "bg-brand/15 text-ink" : "text-dim hover:text-ink"}`}>
      {label}
    </button>
  );

  return (
    <Menu width="w-64" trigger={
      <button className="w-9 h-9 grid place-items-center rounded-lg text-dim hover:text-ink hover:bg-surface2 transition" title="Appearance">
        <Icon name="sliders" className="w-[18px] h-[18px]" />
      </button>
    }>
      <div className="p-2 space-y-3" onClick={(e) => e.stopPropagation()}>
        <MenuLabel>Appearance</MenuLabel>

        <div>
          <p className="text-xs text-muted mb-1.5 px-1">Theme</p>
          <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line">
            {seg("light", prefs.theme, () => set({ theme: "light" }), "☀ Light")}
            {seg("dark", prefs.theme, () => set({ theme: "dark" }), "🌙 Dark")}
          </div>
        </div>

        <div>
          <p className="text-xs text-muted mb-1.5 px-1">Accent</p>
          <div className="flex gap-2 px-1">
            {accents.map((a) => (
              <button key={a.id} onClick={() => set({ accent: a.id })}
                className="w-6 h-6 rounded-full transition"
                style={{ background: a.hex, boxShadow: prefs.accent === a.id ? `0 0 0 2px rgb(var(--c-surface)), 0 0 0 4px ${a.hex}` : "none" }}
                title={a.id} />
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs text-muted mb-1.5 px-1">Font size</p>
          <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line">
            {seg("sm", prefs.font, () => set({ font: "sm" }), "Small")}
            {seg("md", prefs.font, () => set({ font: "md" }), "Medium")}
            {seg("lg", prefs.font, () => set({ font: "lg" }), "Large")}
          </div>
        </div>

        <div>
          <p className="text-xs text-muted mb-1.5 px-1">Density</p>
          <div className="flex gap-1 p-1 rounded-lg bg-bg border border-line">
            {seg("comfortable", prefs.density, () => set({ density: "comfortable" }), "Comfortable")}
            {seg("compact", prefs.density, () => set({ density: "compact" }), "Compact")}
          </div>
        </div>
      </div>
    </Menu>
  );
}
