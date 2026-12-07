"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDay, tripDayNumber } from "@/lib/dates";
import { CATEGORY_LABELS } from "@/lib/expenses/categories";
import type { Category } from "@/lib/money";

/** Fixed categorical slot per category: colour follows the entity, never its rank. */
export const CATEGORY_COLOR: Record<Category, string> = {
  stay: "var(--series-1)",
  food: "var(--series-2)",
  transport: "var(--series-3)",
  activities: "var(--series-4)",
  shopping: "var(--series-5)",
  other: "var(--series-6)",
};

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

/** Donut + legend table (the table carries labels and values, so colour is never the only cue). */
export function CategoryChart({ data, total, fmt }: { data: { category: Category; amount: number }[]; total: number; fmt: (m: number) => string }) {
  const used = data.filter((d) => d.amount > 0);
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[180px_1fr]">
      <div className="mx-auto h-44 w-44" role="img" aria-label="Spending by category (donut chart). Values in the table.">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={used} dataKey="amount" nameKey="category" innerRadius={52} outerRadius={80} paddingAngle={used.length > 1 ? 2 : 0} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}>
              {used.map((d) => (
                <Cell key={d.category} fill={CATEGORY_COLOR[d.category]} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as { category: Category; amount: number } | undefined;
                if (!active || !p) return null;
                return <TipBox title={CATEGORY_LABELS[p.category]} rows={[{ label: "Spent", value: `${fmt(p.amount)} · ${Math.round((p.amount / total) * 100)}%` }]} />;
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <table className="w-full text-sm">
        <caption className="sr-only">Spending by category</caption>
        <tbody>
          {used
            .slice()
            .sort((a, b) => b.amount - a.amount)
            .map((d) => (
              <tr key={d.category} className="border-b last:border-0">
                <td className="py-1.5">
                  <span className="flex items-center gap-2">
                    <span className="size-3 rounded-sm" style={{ background: CATEGORY_COLOR[d.category] }} aria-hidden />
                    {CATEGORY_LABELS[d.category]}
                  </span>
                </td>
                <td className="py-1.5 text-right font-medium tabular-nums">{fmt(d.amount)}</td>
                <td className="w-12 py-1.5 text-right text-muted-foreground tabular-nums">{Math.round((d.amount / total) * 100)}%</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

/** One series: spending per trip day. */
export function DayChart({ data, startDate, fmt }: { data: { day: string; amount: number }[]; startDate: string; fmt: (m: number) => string }) {
  const rows = data.map((d) => ({ ...d, label: `D${tripDayNumber(d.day, startDate)}` }));
  return (
    <div className="h-52" role="img" aria-label={`Spending per day: ${rows.map((r) => `${r.label} ${fmt(r.amount)}`).join(", ")}`}>
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeWidth={1} />
          <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} interval="preserveStartEnd" />
          <YAxis tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} width={44} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { day: string; amount: number; label: string } | undefined;
              if (!active || !p) return null;
              return <TipBox title={`Day ${p.label.slice(1)} · ${formatDay(p.day)}`} rows={[{ label: "Spent", value: fmt(p.amount) }]} />;
            }}
          />
          <Bar dataKey="amount" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Two series per person: what they paid vs. their share (what they consumed). */
export function PaidVsShareChart({ data, fmt }: { data: { name: string; paid: number; share: number }[]; fmt: (m: number) => string }) {
  return (
    <div>
      <div className="mb-2 flex gap-4 text-xs" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-1)" }} /> Paid
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: "var(--series-2)" }} /> Share (consumed)
        </span>
      </div>
      <div style={{ height: Math.max(120, data.length * 56) }} role="img" aria-label="Paid versus share per person. Values in the table below.">
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
            <XAxis type="number" tick={axis} tickLine={false} axisLine={false} tickFormatter={compact} />
            <YAxis type="category" dataKey="name" tick={{ ...axis, fill: "var(--foreground)" }} tickLine={false} axisLine={false} width={72} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as { name: string; paid: number; share: number } | undefined;
                if (!active || !p) return null;
                return (
                  <TipBox
                    title={p.name}
                    rows={[
                      { label: "Paid", value: fmt(p.paid), color: "var(--series-1)" },
                      { label: "Share", value: fmt(p.share), color: "var(--series-2)" },
                      { label: p.paid >= p.share ? "Paid more by" : "Used more by", value: fmt(Math.abs(p.paid - p.share)) },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="paid" fill="var(--series-1)" radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false} />
            <Bar dataKey="share" fill="var(--series-2)" radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
