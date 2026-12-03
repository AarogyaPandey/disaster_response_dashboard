/** Typed, versionable client contract for weather-map context.
 * All times returned by our proxy are UTC ISO 8601 strings ending in Z.
 */
import { getJSON } from './api';

export const WEATHER_POINTS = [
  { id: 'corridor', name: 'Bhotekoshi corridor' },
  { id: 'rasuwagadhi', name: 'Rasuwagadhi area' },
  { id: 'syabrubesi', name: 'Syabrubesi area' }
] as const;

type Meta = {
  provider: string;
  location_id: string;
  location_name: string;
  latitude: number;
  longitude: number;
  timezone: 'UTC';
  disclaimer: string;
};
export type MonitorWeather = Meta & {
  mode: 'monitor';
  data_time: string;
  temperature_c: number | null;
  precipitation_mm: number | null;
  humidity_pct: number | null;
  wind_speed_kmh: number | null;
  weather_code: number | null;
};
export type ForecastHour = {
  time: string;
  temperature_c: number | null;
  precipitation_mm: number | null;
  precipitation_probability_pct: number | null;
  weather_code: number | null;
};
export type ForecastWeather = Meta & {
  mode: 'forecast';
  hours: ForecastHour[];
};
export function getMonitorWeather(location: string) {
  return getJSON<MonitorWeather>(`/weather/monitor?location=${encodeURIComponent(location)}`);
}
export function getForecastWeather(location: string, days = 3) {
  return getJSON<ForecastWeather>(`/weather/forecast?location=${encodeURIComponent(location)}&days=${days}`);
}
export function toFahrenheit(value: number | null | undefined): string {
  return value == null ? '—' : `${Math.round(value * 9 / 5 + 32)}°F`;
}
export function asValue(value: number | null | undefined, suffix: string, digits = 0): string {
  return value == null ? '—' : `${value.toFixed(digits)} ${suffix}`;
}
export function isoUtcLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
export function weatherLabel(code: number | null | undefined): string {
  if (code == null) return 'Weather';
  if (code <= 1) return 'Clear';
  if (code <= 3) return 'Cloudy';
  if (code <= 48) return 'Fog';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  if (code <= 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorms';
  return 'Weather';
}
