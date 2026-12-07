import { Activity, CloudSun, Layers3, Ruler } from "lucide-react";

export type MapPanelSection = "event" | "weather" | "layers" | "tools";

const sections: { id: MapPanelSection; label: string; icon: typeof Activity }[] = [
  { id: "event", label: "Event", icon: Activity },
  { id: "weather", label: "Weather", icon: CloudSun },
  { id: "layers", label: "Layers", icon: Layers3 },
  { id: "tools", label: "Tools", icon: Ruler },
];

export default function MapPanelRail({
  active,
  onSelect,
}: {
  active: MapPanelSection;
  onSelect: (section: MapPanelSection) => void;
}) {
  return (
    <nav className="map-panel-rail" aria-label="Map workspace sections">
      {sections.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          aria-pressed={active === id}
          title={label}
          className={active === id ? "is-active" : ""}
          onClick={() => onSelect(id)}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
