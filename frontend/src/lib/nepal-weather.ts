import { getJSON } from './api';

export type WeatherVariable = 'temperature' | 'precipitation';
export type WeatherView = 'point' | 'grid';
export type WeatherTab = 'monitor' | 'forecast';

export type NepalWeatherSite = {
  id: string;
  latitude: number;
  longitude: number;
  current: {
    time: string;
    temperature_c: number | null;
    precipitation_mm: number | null;
    humidity_pct: number | null;
    wind_kmh: number | null;
    weather_code: number | null;
  };
  hourly: {
    temperature_c: (number | null)[];
    precipitation_mm: (number | null)[];
    precipitation_probability_pct: (number | null)[];
    weather_code: (number | null)[];
  };
};

export type NepalWeather = {
  provider: string;
  data_type: string;
  timezone: 'UTC';
  timestamps: string[];
  samples: NepalWeatherSite[];
  display_grid: GeoJSON.FeatureCollection;
  display_grid_method: string;
  mask_source: string;
};

export function fetchNepalWeather(hours = 48): Promise<NepalWeather> {
  return getJSON<NepalWeather>(`/weather/nepal?hours=${hours}`);
}

export function cToF(v: number | null): number | null {
  return v == null ? null : v * 9 / 5 + 32;
}

export function siteValue(site: NepalWeatherSite, mode: WeatherTab, variable: WeatherVariable, index: number): number | null {
  if (mode === 'monitor') {
    return variable === 'temperature' ? cToF(site.current.temperature_c) : site.current.precipitation_mm;
  }
  const raw = variable === 'temperature' ? site.hourly.temperature_c[index] : site.hourly.precipitation_mm[index];
  return variable === 'temperature' ? cToF(raw) : raw;
}

function rgbColor(color: string): [number, number, number] {
  return [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)) as [number, number, number];
}
function blendColor(a: string, b: string, t: number): string {
  const left = rgbColor(a);
  const right = rgbColor(b);
  const components = left.map((value, index) =>
    Math.max(0, Math.min(255, Math.round(value * (1 - t) + right[index] * t))));
  return '#' + components.map(value => value.toString(16).padStart(2, '0')).join('');
}
function sampleColor(value: number | null, variable: WeatherVariable): string {
  if (value == null) return '#a9bac5';
  const stops: Array<[number, string]> = variable === 'temperature'
    ? [[15,'#627bb7'],[35,'#6fafd6'],[50,'#8cc5ba'],[65,'#e0d69d'],[77,'#e9aa70'],[93,'#d66f58']]
    : [[0,'#b9cad2'],[.5,'#9ed6d5'],[2,'#62b3cc'],[4,'#427bb6'],[8,'#31549c'],[18,'#563f86']];
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [stop, color] = stops[i];
    if (value <= stop) {
      const [low, base] = stops[i - 1];
      return blendColor(base, color, (value - low) / (stop - low));
    }
  }
  return stops[stops.length - 1][1];
}

export function weatherLegend(variable: WeatherVariable): { label: string; color: string }[] {
  return variable === 'temperature' ? [
    { label: '<30°F', color: '#627bb7' }, { label: '30–45', color: '#6fafd6' },
    { label: '45–60', color: '#8cc5ba' }, { label: '60–70', color: '#e0d69d' },
    { label: '70–80', color: '#e9aa70' }, { label: '80+', color: '#d66f58' }
  ] : [
    { label: 'Dry', color: '#b9cad2' }, { label: '<1', color: '#9ed6d5' },
    { label: '1–2.5', color: '#62b3cc' }, { label: '2.5–5', color: '#427bb6' },
    { label: '5–10', color: '#31549c' }, { label: '10+', color: '#563f86' }
  ];
}

function interpolate(cell: [number, number], values: Array<{ lon: number; lat: number; value: number }>): number | null {
  const distances = values.map(({lon, lat, value}) => {
    const dx = (lon - cell[0]) * Math.cos(cell[1] * Math.PI / 180);
    const dy = lat - cell[1];
    return { d2: dx * dx + dy * dy, value };
  }).sort((a, b) => a.d2 - b.d2).slice(0, 6);
  if (!distances.length) return null;
  if (distances[0].d2 < 1e-8) return distances[0].value;
  let numerator = 0;
  let denominator = 0;
  for (const item of distances) {
    const weight = 1 / Math.max(item.d2, 0.0001);
    numerator += item.value * weight;
    denominator += weight;
  }
  return denominator ? numerator / denominator : null;
}

export function buildNepalWeatherFeatures(data: NepalWeather, mode: WeatherTab, variable: WeatherVariable, index: number) {
  const values = data.samples.map(site => ({
    lon: site.longitude, lat: site.latitude, value: siteValue(site, mode, variable, index)
  }));
  const valid = values.filter((item): item is {lon: number; lat: number; value: number} => item.value != null);

  const points: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: data.samples.map(site => {
      const value = siteValue(site, mode, variable, index);
      const label = value == null ? '—' : variable === 'temperature' ? `${Math.round(value)}°F` : `${value.toFixed(1)} mm`;
      return {
        type: 'Feature', properties: { id: site.id, value, label, color: sampleColor(value, variable),
          time: mode === 'monitor' ? site.current.time : data.timestamps[index] },
        geometry: { type: 'Point', coordinates: [site.longitude, site.latitude] }
      };
    })
  };

  const grid: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: data.display_grid.features.map(feature => {
      const lon = Number(feature.properties?.longitude);
      const lat = Number(feature.properties?.latitude);
      const value = interpolate([lon, lat], valid);
      return {
        type: 'Feature', geometry: feature.geometry,
        properties: { value, color: sampleColor(value, variable) }
      };
    })
  };

  return { points, grid };
}

export type WeatherFrame = {
  provider: string;
  time: string;
  mode: WeatherTab;
  variable: WeatherVariable;
  points: GeoJSON.FeatureCollection;
  grid: GeoJSON.FeatureCollection;
  point_range: { minimum: number | null; maximum: number | null };
  grid_range: { minimum: number | null; maximum: number | null };
  sample_count: number;
  cell_count: number;
  processing: string;
};
export function fetchWeatherFrame(
  mode: WeatherTab,
  variable: WeatherVariable,
  index: number,
  region: { level: string; id: number } | null,
  signal?: AbortSignal
): Promise<WeatherFrame> {
  const query = new URLSearchParams({
    mode, variable, hour: String(mode === 'forecast' ? index : 0)
  });
  if (region) {
    query.set('level', region.level);
    query.set('id', String(region.id));
  }
  // Fetch API is used for cancellation during rapid slider/filter changes.
  return fetch(`/api/weather/frame?${query.toString()}`, {signal})
    .then(async response => {
      if (!response.ok) throw new Error(`Weather map request failed (${response.status})`);
      return response.json() as Promise<WeatherFrame>;
    });
}
