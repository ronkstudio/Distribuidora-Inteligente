"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtMoney0 } from "@/lib/utils/format";

interface Day {
  key: string;
  label: string;
  pedidos: number;
  importe: number;
}

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Day }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-[var(--shadow-pop)]">
      <p className="font-medium text-ink">{d.label}</p>
      <p className="mt-1 text-ink-2">
        <span className="tabular font-semibold text-ink">{d.pedidos}</span> pedidos
      </p>
      <p className="text-ink-3">{fmtMoney0(d.importe)} vendidos</p>
    </div>
  );
}

/** Pedidos por día (una sola serie: sin leyenda; el importe se muestra en el tooltip y en la tabla). */
export function ActivityChart({ data }: { data: Day[] }) {
  return (
    <div className="h-[240px] w-full" role="img" aria-label={`Pedidos de los últimos 7 días: ${data.map((d) => `${d.label} ${d.pedidos}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#e4e7ec" }} tick={{ fontSize: 12, fill: "#667085" }} interval={0} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#98a2b3" }} width={44} />
          <Tooltip content={<Tip />} cursor={{ fill: "#f0f2f5" }} />
          <Bar dataKey="pedidos" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
