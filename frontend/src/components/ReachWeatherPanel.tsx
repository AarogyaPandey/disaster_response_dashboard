import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SectionHead } from "./UI";
import { fetchReachWeather, type ReachWeather } from "../lib/exposure";
import { fmt } from "../lib/api";

type DailyWeather = {
  date: string;
  precipitation_mm: number | null;
};

export default function ReachWeatherPanel({ reachId }: { reachId: string }) {
  const [weather, setWeather] = useState<ReachWeather>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setWeather(undefined);
    setError("");
    setLoading(true);
    fetchReachWeather(reachId, controller.signal)
      .then(setWeather)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Historical weather is unavailable.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reachId]);

  const daily = useMemo(() => {
    if (!weather) return [];
    const totals = new Map<string, { precipitation: number; samples: number }>();
    weather.data.hourly.time.forEach((time, index) => {
      const date = time.slice(0, 10);
      const value = weather.data.hourly.precipitation[index];
      const total = totals.get(date) ?? { precipitation: 0, samples: 0 };
      if (value != null && Number.isFinite(value)) {
        total.precipitation += value;
        total.samples += 1;
      }
      totals.set(date, total);
    });
    return Array.from(totals, ([date, value]): DailyWeather => ({
      date,
      precipitation_mm: value.samples ? value.precipitation : null,
    }));
  }, [weather]);

  const temperatures = weather?.data.hourly.temperature_2m.filter(
    (value): value is number => value != null && Number.isFinite(value),
  ) ?? [];
  const meanTemperature = temperatures.length
    ? temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length
    : null;

  return (
    <section className="panel analytics-weather-panel">
      <SectionHead
        title={`Historical weather context · ${reachId}`}
        subtitle="Open-Meteo daily precipitation for the selected reach representative point."
      />
      {loading && <p role="status">Loading historical weather...</p>}
      {!loading && error && <p role="alert">{error}</p>}
      {!loading && !error && weather && (
        <>
          <div className="analytics-weather-summary">
            <span>Mean temperature</span>
            <strong>
              {meanTemperature == null
                ? "Unavailable"
                : `${fmt(meanTemperature, 1)} ${weather.data.hourly_units.temperature_2m}`}
            </strong>
            <span>UTC · {weather.start_date} to {weather.end_date}</span>
          </div>
          {daily.some((item) => item.precipitation_mm != null) ? (
            <div className="analytics-weather-chart" role="img" aria-label="Daily precipitation with the 2026-08-26 UTC event date marked">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily} margin={{ top: 10, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--fs-line)" />
                  <XAxis dataKey="date" tick={{ fontSize: 9 }} minTickGap={18} />
                  <YAxis
                    width={38}
                    tick={{ fontSize: 9 }}
                    unit={` ${weather.data.hourly_units.precipitation}`}
                  />
                  <Tooltip
                    contentStyle={{ color: "var(--fs-ink)" }}
                    formatter={(value) => [
                      value == null
                        ? "Unavailable"
                        : `${fmt(Number(value), 1)} ${weather.data.hourly_units.precipitation}`,
                      "Daily precipitation",
                    ]}
                  />
                  <ReferenceLine
                    x={weather.event_date}
                    stroke="#c85a45"
                    strokeDasharray="4 3"
                    label={{ value: "Event", position: "insideTopRight", fill: "#9b4435", fontSize: 9 }}
                  />
                  <Bar dataKey="precipitation_mm" name="Precipitation" fill="#4388b2" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p>No precipitation values were returned for this period.</p>
          )}
          <p className="analytics-weather-caveat">
            Context only. Historical reanalysis is not causal attribution, a prediction, or a warning.
          </p>
        </>
      )}
    </section>
  );
}
