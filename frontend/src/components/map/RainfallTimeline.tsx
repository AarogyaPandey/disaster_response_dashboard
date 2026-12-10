import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type HistoricalResponse = {
  source: string;
  interpretation: string;
  data: {
    hourly?: {
      time?: string[];
      precipitation?: (number | null)[];
    };
    hourly_units?: {
      precipitation?: string;
    };
  };
};

type DailyRain = { day: string; total_mm: number | null };

export default function RainfallTimeline() {
  const [response, setResponse] = useState<HistoricalResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      latitude: "28.14",
      longitude: "85.32",
      start_date: "2026-08-20",
      end_date: "2026-08-28",
    });
    fetch(`/api/weather/historical?${query}`, { signal: controller.signal })
      .then(async (result) => {
        if (!result.ok) throw new Error(`Historical weather request failed (${result.status})`);
        return await result.json() as HistoricalResponse;
      })
      .then((data) => {
        if (!controller.signal.aborted) setResponse(data);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Historical rainfall is unavailable.");
        }
      });
    return () => controller.abort();
  }, []);

  const daily = useMemo<DailyRain[]>(() => {
    const times = response?.data.hourly?.time ?? [];
    const precipitation = response?.data.hourly?.precipitation ?? [];
    const totals = new Map<string, { total: number; count: number }>();
    times.forEach((time, index) => {
      const day = time.slice(0, 10);
      const total = totals.get(day) ?? { total: 0, count: 0 };
      const amount = precipitation[index];
      if (typeof amount === "number" && Number.isFinite(amount)) {
        total.total += amount;
        total.count += 1;
      }
      totals.set(day, total);
    });
    return Array.from(totals, ([day, total]) => ({
      day,
      total_mm: total.count ? Number(total.total.toFixed(2)) : null,
    }));
  }, [response]);

  return (
    <section className="rainfall-timeline" aria-label="Historical rainfall context">
      <div className="rainfall-heading">
        <div>
          <span>EVENT-WINDOW CONTEXT · UTC</span>
          <h2>Rainfall around 2026-08-26 UTC</h2>
        </div>
        <small>2026-08-20 to 2026-08-28 UTC</small>
      </div>
      {error ? <p role="alert">{error}</p> : !response ? (
        <p role="status">Loading historical rainfall…</p>
      ) : (
        <>
          <div className="rainfall-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={daily} margin={{ top: 8, right: 6, bottom: 0, left: -18 }}>
                <CartesianGrid vertical={false} stroke="var(--fs-line)" />
                <XAxis
                  dataKey="day"
                  tickFormatter={(day: string) => day.slice(5)}
                  tick={{ fontSize: 9 }}
                />
                <YAxis unit=" mm" tick={{ fontSize: 9 }} />
                <Tooltip
                  labelFormatter={(day) => `${day} 00:00 UTC`}
                  formatter={(amount) => [amount == null ? "Unavailable" : `${amount} mm`, "Daily total"]}
                />
                <Bar dataKey="total_mm" fill="#438b8f" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p>
            {response.source}. {response.interpretation}
            {" "}Context only; this does not attribute or predict flooding.
          </p>
        </>
      )}
    </section>
  );
}
