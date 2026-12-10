import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, MapPinned, RotateCcw, Search, X } from 'lucide-react';
import {
  ARRAY_KEYS, LEVELS, LEVEL_LABELS,
  type AdminHierarchy, type AdminItem, type AdminLevel, type AdminSelection
} from '../lib/admin';

type Props = {
  hierarchy: AdminHierarchy | null;
  selection: AdminSelection;
  onSelect: (level: AdminLevel, id: number | null) => void;
  busy: boolean;
  error: string;
  onExpandMobile?: () => void;
};
const MAX_SHOWN = 80;

export default function AdminFilters({ hierarchy, selection, onSelect, busy, error, onExpandMobile }: Props) {
  const [open, setOpen] = useState<AdminLevel | null>(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) { setOpen(null); setExpanded(false); }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(null); setExpanded(false); }
    };
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onEscape);
    };
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const items = useMemo(() => {
    if (!hierarchy) return null;
    const municipalities = new Map(hierarchy.municipalities.map(item => [item.id, item]));
    const districts = new Map(hierarchy.districts.map(item => [item.id, item]));

    const province = selection.province;
    const district = selection.district;
    const municipality = selection.municipality;
    const match = (item: AdminItem) =>
      (province == null || item.province_id === province) &&
      (district == null || item.district_id === district) &&
      (municipality == null || item.municipality_id === municipality);

    const wards = hierarchy.wards.filter(item => match(item)).map(item => {
      const muni = municipalities.get(item.municipality_id ?? -1);
      const dist = districts.get(item.district_id ?? -1);
      return { ...item, label: `Ward ${item.number} · ${muni?.label ?? 'Municipality'} · ${dist?.label ?? ''}` };
    });

    return {
      province: hierarchy.provinces,
      district: hierarchy.districts.filter(item => province == null || item.province_id === province),
      municipality: hierarchy.municipalities.filter(item =>
        (province == null || item.province_id === province) &&
        (district == null || item.district_id === district)),
      ward: wards
    };
  }, [hierarchy, selection.province, selection.district, selection.municipality]);

  const labels = useMemo(() => {
    if (!hierarchy) return {} as Record<AdminLevel, string>;
    const districts = new Map(hierarchy.districts.map(item => [item.id, item]));
    const municipalities = new Map(hierarchy.municipalities.map(item => [item.id, item]));
    const byLevel = {} as Record<AdminLevel, string>;
    for (const level of LEVELS) {
      const id = selection[level];
      const item = hierarchy[ARRAY_KEYS[level]].find(option => option.id === id);
      byLevel[level] = item?.label ?? `All ${LEVEL_LABELS[level].toLowerCase()}s`;
      if (level === 'ward' && item) {
        const name = municipalities.get(item.municipality_id ?? -1)?.label ??
          districts.get(item.district_id ?? -1)?.label;
        byLevel[level] = `Ward ${item.number} · ${name ?? ''}`;
      }
    }
    return byLevel;
  }, [hierarchy, selection]);

  function activate(level: AdminLevel, id: number | null) {
    onSelect(level, id);
    setOpen(null);
    setSearch('');
  }
  const activeCount = LEVELS.filter(level => selection[level] != null).length;

  return <div ref={root} className={`fs-admin-bar fs-admin-compact ${expanded ? 'fs-admin-bar--expanded' : ''}`}
    role="group" aria-label="Geographic filter">
    <button type="button" className="fs-geo-filter-toggle" aria-expanded={expanded}
      onClick={() => {
        if (!expanded && window.innerWidth <= 760) onExpandMobile?.();
        setExpanded(value => !value);
        setOpen(null);
      }}>
      <MapPinned size={17}/><span>Geographic filter</span>
      {activeCount > 0 && <small>{activeCount}</small>}
      <ChevronDown size={15}/>
    </button>
    {expanded && <div className="fs-geo-filter-fields">
    {LEVELS.map(level => {
      const candidates = items?.[level] ?? [];
      const match = search.trim().toLowerCase();
      const filtered = open === level && match
        ? candidates.filter(item => item.label.toLowerCase().includes(match))
        : candidates;
      const shown = filtered.slice(0, MAX_SHOWN);
      return <div className={`fs-admin-filter fs-admin-filter--${level}`} key={level}>
        <button type="button" aria-label={`Select ${LEVEL_LABELS[level]}`}
          aria-expanded={open === level}
          className={`fs-admin-filter-button ${selection[level] != null ? 'has-value' : ''}`}
          disabled={!hierarchy}
          onClick={() => { setOpen(current => current === level ? null : level); setSearch(''); }}>
          <span><small>{LEVEL_LABELS[level]}</small><strong title={labels[level]}>{labels[level] || 'Loading…'}</strong></span>
          <ChevronDown size={15} aria-hidden="true"/>
        </button>
        {open === level && <div className={`fs-admin-dropdown fs-admin-dropdown--${level}`}>
          <div className="fs-admin-search"><Search size={15}/>
            <input ref={input} type="search" aria-label={`Search ${LEVEL_LABELS[level]}`}
              placeholder={`Search ${LEVEL_LABELS[level].toLowerCase()}…`}
              value={search} onChange={event => setSearch(event.target.value)}/>
          </div>
          <div className="fs-admin-options" role="listbox" aria-label={LEVEL_LABELS[level]}>
            <button role="option" aria-selected={selection[level] == null}
              className={selection[level] == null ? 'selected' : ''} type="button"
              onClick={() => activate(level, null)}>All {LEVEL_LABELS[level].toLowerCase()}s</button>
            {shown.map(item => <button type="button" role="option"
              aria-selected={selection[level] === item.id}
              className={selection[level] === item.id ? 'selected' : ''}
              onClick={() => activate(level, item.id)} key={item.id}
              title={item.label}>{item.label}</button>)}
            {shown.length === 0 && <span className="fs-admin-no-results">No matching areas</span>}
          </div>
          {filtered.length > MAX_SHOWN && <div className="fs-admin-count">
            Showing {MAX_SHOWN} of {filtered.length.toLocaleString()} · Type to search
          </div>}
        </div>}
      </div>;
    })}
    {activeCount > 0 && <button type="button" className="fs-admin-clear"
      title="Clear geographic filters" aria-label="Clear geographic filters"
      onClick={() => {
        for (const level of LEVELS) if (selection[level] != null) onSelect(level, null);
        setOpen(null);
      }}><RotateCcw size={16}/></button>}
    <small className="fs-geo-filter-note">
      Zooms and highlights the area. Monitor/Forecast weather is filtered; Flood layers and exposure metrics remain study-wide.
    </small>
    </div>}
    {busy && <span className="fs-admin-loading" role="status">Loading area…</span>}
    {error && <span className="fs-admin-error" role="status" title={error}><X size={14}/></span>}
  </div>;
}
