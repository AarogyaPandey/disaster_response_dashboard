import { getJSON } from './api';

export type AdminLevel = 'province' | 'district' | 'municipality' | 'ward';
export type AdminSelection = Record<AdminLevel, number | null>;
export type AdminItem = {
  id: number;
  label: string;
  province_id?: number;
  district_id?: number;
  municipality_id?: number;
  number?: number;
  type?: string;
};
export type AdminHierarchy = {
  provinces: AdminItem[];
  districts: AdminItem[];
  municipalities: AdminItem[];
  wards: AdminItem[];
  source: string;
  crs: string;
};
export type AdminRegion = {
  level: AdminLevel;
  id: number;
  bbox: [number, number, number, number];
  boundary: GeoJSON.FeatureCollection;
  grid: GeoJSON.FeatureCollection;
  point_ids: string[];
};
export const EMPTY_ADMIN_SELECTION: AdminSelection = {
  province: null, district: null, municipality: null, ward: null
};
export const LEVELS: AdminLevel[] = ['province', 'district', 'municipality', 'ward'];
export const LEVEL_LABELS: Record<AdminLevel, string> = {
  province: 'Province', district: 'District',
  municipality: 'Municipality', ward: 'Ward'
};
export const ARRAY_KEYS: Record<AdminLevel, keyof Pick<AdminHierarchy, 'provinces' | 'districts' | 'municipalities' | 'wards'>> = {
  province: 'provinces', district: 'districts',
  municipality: 'municipalities', ward: 'wards'
};
export function getActiveRegion(selection: AdminSelection): { level: AdminLevel; id: number } | null {
  for (const level of [...LEVELS].reverse()) {
    if (selection[level] != null) return { level, id: selection[level]! };
  }
  return null;
}
export function getAdminHierarchy(): Promise<AdminHierarchy> {
  return getJSON<AdminHierarchy>('/admin/hierarchy');
}
export function updateAdminSelection(
  previous: AdminSelection, level: AdminLevel, id: number | null
): AdminSelection {
  const result = { ...previous, [level]: id };
  if (id != null) {
    for (const later of LEVELS.slice(LEVELS.indexOf(level) + 1)) result[later] = null;
  }
  return result;
}
