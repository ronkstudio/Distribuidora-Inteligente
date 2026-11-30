"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtMoney0, plural } from "@/lib/utils/format";

interface Day {
  key: string;
  label: string;
  importe: number;
  pedidos: number;
}

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Day }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-[var(--shadow-pop)]">
      <p className="font-medium text-ink">{d.label}</p>
      <p className="tabular mt-1 font-semibold text-ink">{fmtMoney0(d.importe)}</p>
      <p className="text-ink-3">{plural(d.pedidos, "pedido")}</p>
    </div>
  );
}

const compact = (v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace(".", ",")} M` : v >= 1000 ? `${Math.round(v / 1000)} k` : String(v));

/** Ventas por día (una serie; el detalle va en el tooltip). */
export function SalesChart({ data }: { data: Day[] }) {
  const every = data.length > 31 ? 6 : data.length > 14 ? 2 : 0;
  return (
    <div className="h-[240px] w-full" role="img" aria-label={`Ventas por día del período: ${data.length} días`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#e4e7ec" }} tick={{ fontSize: 11, fill: "#667085" }} interval={every} />
          <YAxis tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#98a2b3" }} width={44} />
          <Tooltip content={<Tip />} cursor={{ fill: "#f0f2f5" }} />
          <Bar dataKey="importe" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
