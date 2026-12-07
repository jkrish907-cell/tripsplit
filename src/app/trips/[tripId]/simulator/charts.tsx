"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDay, tripDayNumber } from "@/lib/dates";
import { CATEGORY_LABELS } from "@/lib/expenses/categories";
import type { SimulatedCategory, SimulatedDay } from "@/lib/money";

const axis = { fontSize: 11, fill: "var(--chart-axis)" };

function compact(minor: number) {
  const v = minor / 100;
  if (v >= 100000) return `${+(v / 100000).toFixed(1)}L`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

function TipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2 tabular-nums">
          {r.color && <span className="size-2.5 rounded-sm" style={{ background: r.color }} />}
          <span className="text-muted-foreground">{r.label}</span>
          <span className="ml-auto pl-3 font-medium">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

/** Stacked day bar chart: kept actual vs hypothetical per day, 2 series + legend. */
export function SimDayStackedChart({
  data,
  startDate,
  fmt,
}: {
  data: SimulatedDay[];
  startDate: string;
  fmt: (m: number) => string;
}) {
  const rows = data.map((d) => ({
    ...d,
    label: `D${tripDayNumber(d.day, startDate)}`,
  }));

  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-1)" }} /> Actual (kept)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-2)" }} /> Hypothetical
        </span>
      </div>
      <div
        className="h-52"
        role="img"
        aria-label={`Projected daily spending: ${rows.map((r) => `${r.label} actual ${fmt(r.actual)} plus hypothetical ${fmt(r.hypothetical)}`).join(", ")}`}
      >
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeWidth={1} />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} interval="preserveStartEnd" />
            <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} width={44} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (SimulatedDay & { label: string }) | undefined;
                if (!active || !p) return null;
                return (
                  <TipBox
                    title={`Day ${p.label.slice(1)} · ${formatDay(p.day)}`}
                    rows={[
                      { label: "Actual (kept)", value: fmt(p.actual), color: "var(--series-1)" },
                      { label: "Hypothetical", value: fmt(p.hypothetical), color: "var(--series-2)" },
                      { label: "Projected", value: fmt(p.projected) },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="actual" stackId="day" fill="var(--series-1)" maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="hypothetical" stackId="day" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Category grouped bars: current vs projected, with legend and summary table. */
export function SimCategoryCompareChart({
  data,
  fmt,
}: {
  data: SimulatedCategory[];
  fmt: (m: number) => string;
}) {
  const used = data
    .filter((d) => d.current > 0 || d.projected > 0)
    .map((d) => ({ ...d, name: CATEGORY_LABELS[d.category] }));

  if (used.length === 0) {
    return <p className="text-xs text-muted-foreground">No expenses in this scenario yet.</p>;
  }

  return (
    <div className="grid gap-3">
      <div className="flex gap-4 text-xs" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-1)" }} /> Current
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-3)" }} /> Projected
        </span>
      </div>
      <div
        style={{ height: Math.max(120, used.length * 48) }}
        role="img"
        aria-label="Category spending: current versus projected. Values in the table below."
      >
        <ResponsiveContainer>
          <BarChart data={used} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="24%">
            <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
            <XAxis type="number" tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} />
            <YAxis type="category" dataKey="name" tick={{ ...axis, fill: "var(--foreground)" }} tickLine={false} axisLine={false} width={76} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (SimulatedCategory & { name: string }) | undefined;
                if (!active || !p) return null;
                return (
                  <TipBox
                    title={p.name}
                    rows={[
                      { label: "Current", value: fmt(p.current), color: "var(--series-1)" },
                      { label: "Projected", value: fmt(p.projected), color: "var(--series-3)" },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="current" fill="var(--series-1)" radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
            <Bar dataKey="projected" fill="var(--series-3)" radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="w-full text-xs">
        <caption className="sr-only">Category current versus projected spending</caption>
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="pb-1.5 font-normal">Category</th>
            <th className="pb-1.5 text-right font-normal">Current</th>
            <th className="pb-1.5 text-right font-normal">Projected</th>
          </tr>
        </thead>
        <tbody>
          {used.map((d) => (
            <tr key={d.category} className="border-t">
              <td className="py-1.5 font-medium">{d.name}</td>
              <td className="py-1.5 text-right tabular-nums text-muted-foreground">{fmt(d.current)}</td>
              <td className="py-1.5 text-right font-medium tabular-nums">{fmt(d.projected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const COMPARE_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"] as const;

export interface CompareCategorySeries {
  key: string;
  label: string;
  byCategory: SimulatedCategory[];
}

/** Grouped bar chart of category totals across Current trip + up to 3 scenarios, with legend & table. */
export function MultiScenarioCategoryChart({
  series,
  fmt,
}: {
  series: CompareCategorySeries[];
  fmt: (m: number) => string;
}) {
  const categories = series[0]?.byCategory.map((c) => c.category) ?? [];
  const rows = categories
    .map((cat) => {
      const row: Record<string, string | number> = {
        category: cat,
        name: CATEGORY_LABELS[cat],
      };
      let maxVal = 0;
      series.forEach((s, idx) => {
        const val =
          idx === 0
            ? (s.byCategory.find((c) => c.category === cat)?.current ?? 0)
            : (s.byCategory.find((c) => c.category === cat)?.projected ?? 0);
        row[s.key] = val;
        if (val > maxVal) maxVal = val;
      });
      return { row, maxVal };
    })
    .filter((x) => x.maxVal > 0)
    .map((x) => x.row);

  if (rows.length === 0) {
    return <p className="text-xs text-muted-foreground">No category spending to compare yet.</p>;
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-hidden>
        {series.map((s, idx) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: COMPARE_COLORS[idx % COMPARE_COLORS.length] }} />
            <span className="max-w-[140px] truncate">{s.label}</span>
          </span>
        ))}
      </div>

      <div
        className="h-60 min-w-0"
        role="img"
        aria-label="Grouped bar chart comparing category totals across the current trip and selected scenarios."
      >
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 4, left: -12, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeWidth={1} />
            <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} />
            <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} width={44} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as Record<string, string | number> | undefined;
                if (!active || !p) return null;
                return (
                  <TipBox
                    title={String(p.name)}
                    rows={series.map((s, idx) => ({
                      label: s.label,
                      value: fmt(Number(p[s.key] ?? 0)),
                      color: COMPARE_COLORS[idx % COMPARE_COLORS.length],
                    }))}
                  />
                );
              }}
            />
            {series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                fill={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="w-full max-w-full overflow-x-auto">
        <table className="w-full min-w-[360px] text-xs">
          <caption className="sr-only">Category totals by scenario</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="pb-1.5 pr-2 font-normal">Category</th>
              {series.map((s, idx) => (
                <th key={s.key} className="pb-1.5 px-2 text-right font-normal">
                  <span className="inline-flex items-center justify-end gap-1">
                    <span className="size-2 shrink-0 rounded-xs" style={{ background: COMPARE_COLORS[idx % COMPARE_COLORS.length] }} aria-hidden />
                    <span className="max-w-[90px] truncate">{s.label}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.category)} className="border-t">
                <td className="py-1.5 pr-2 font-medium">{String(r.name)}</td>
                {series.map((s) => (
                  <td key={s.key} className="py-1.5 px-2 text-right tabular-nums">
                    {fmt(Number(r[s.key] ?? 0))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
