import { useRef } from "react";

type Option = { value: string; label: string; disabled?: boolean };

export default function ScrollSelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const close = () => {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
  };
  return (
    <details ref={menu} className="scroll-select"
      onKeyDown={(event) => { if (event.key === "Escape" && menu.current?.open) { event.stopPropagation(); close(); } }}>
      <summary ref={trigger} aria-label={label}>
        <span>{options.find((option) => option.value === value)?.label ?? label}</span>
      </summary>
      <div className="scroll-select-options" role="group" aria-label={label}>
        {options.map((option) => (
          <button key={option.value} type="button" disabled={option.disabled}
            aria-pressed={option.value === value} onClick={() => { onChange(option.value); close(); }}>
            {option.label}
          </button>
        ))}
      </div>
    </details>
  );
}
