"use client";

import { DollarSign, Download, Percent, Receipt, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SalesChart } from "@/components/SalesChart";
import { Button, Card, CardHeader, EmptyState, PageHeader, Select, Stat, Tabs, cx } from "@/components/ui/primitives";
import { CHANNEL_LABEL } from "@/lib/domain/constants";
import type { OrderChannel } from "@/lib/domain/types";
import { periodFromPreset, salesReport } from "@/lib/services/reports";
import { useDb } from "@/lib/store/StoreProvider";
import { clientHref } from "@/lib/routes";
import { downloadCSV } from "@/lib/utils/csv";
import { dayKey, fmtDate, fmtMoney0, fmtNum, plural } from "@/lib/utils/format";

type Preset = "7d" | "30d" | "90d" | "mes" | "mes_anterior";
type View = "productos" | "clientes" | "categorias" | "canales";
const PRESETS: { value: Preset; label: string }[] = [
  { value: "7d", label: "Últimos 7 días" },
  { value: "30d", label: "Últimos 30 días" },
  { value: "90d", label: "Últimos 90 días" },
  { value: "mes", label: "Este mes" },
  { value: "mes_anterior", label: "Mes anterior" },
];
const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")} %`;

/** Margen bajo: se resalta para revisar precios o costos. */
function MarginCell({ m }: { m: number }) {
  return <span className={cx("tabular", m < 0.05 ? "font-semibold text-bad" : m < 0.1 ? "text-warn" : "text-ink-2")}>{pct(m)}</span>;
}

export default function ReportsPage() {
  const db = useDb();
  const [preset, setPreset] = useState<Preset>("30d");
  const [view, setView] = useState<View>("productos");
  const [sort, setSort] = useState<"amount" | "margin">("amount");
  const r = useMemo(() => salesReport(db, periodFromPreset(preset)), [db, preset]);
  const label = PRESETS.find((p) => p.value === preset)!.label.toLowerCase();

  const products = useMemo(() => [...r.products].sort((a, b) => (sort === "margin" ? a.margin - b.margin : b.amount - a.amount)), [r.products, sort]);

  const exportView = () => {
    const name = `reporte-${view}-${dayKey(new Date())}.csv`;
    const head = ["Ventas", "Costo", "Ganancia", "Margen %", "Pedidos"];
    const vals = (x: { amount: number; cost: number; profit: number; margin: number; orderCount: number }) => [x.amount, x.cost, x.profit, Math.round(x.margin * 1000) / 10, x.orderCount];
    if (view === "productos") downloadCSV(name, ["Código", "Producto", "Unidades", ...head], products.map((p) => [p.sku, p.name, p.units, ...vals(p)]));
    if (view === "clientes") downloadCSV(name, ["Cliente", ...head, "Último pedido"], r.clients.map((c) => [c.name, ...vals(c), fmtDate(c.last)]));
    if (view === "categorias") downloadCSV(name, ["Categoría", ...head], r.categories.map((c) => [c.name, ...vals(c)]));
    if (view === "canales") downloadCSV(name, ["Medio", ...head], r.channels.map((c) => [CHANNEL_LABEL[c.id as OrderChannel], ...vals(c)]));
  };

  const th = "px-3 py-2.5 text-right font-medium";
  return (
    <>
      <PageHeader
        title="Reportes"
        description="Ventas, márgenes y clientes del período. Cuentan los pedidos confirmados, en curso y entregados; no los que esperan revisión ni los cancelados."
        actions={
          <Select value={preset} onChange={(e) => setPreset(e.target.value as Preset)} aria-label="Período" className="!w-auto">
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Ventas" value={fmtMoney0(r.amount)} sub={`${plural(r.orders, "pedido")} · ${plural(r.activeClients, "cliente")}`} icon={<DollarSign className="h-4 w-4" />} tone="blue" />
        <Stat label="Ganancia bruta" value={fmtMoney0(r.profit)} sub={`Margen ${pct(r.margin)}${r.estimatedCost ? " (estimado)" : ""}`} icon={<Percent className="h-4 w-4" />} tone="green" />
        <Stat label="Ticket promedio" value={fmtMoney0(r.average)} icon={<Receipt className="h-4 w-4" />} />
        <Stat label="Pedidos por el portal" value={pct(r.portalShare)} sub="Cuanto más alto, menos carga manual" icon={<ShoppingBag className="h-4 w-4" />} tone="violet" />
      </div>

      {r.orders === 0 ? (
        <Card>
          <EmptyState title="No hay ventas en este período" description="Probá con un período más largo." />
        </Card>
      ) : (
        <>
          <Card padded={false} className="mb-6">
            <CardHeader title="Ventas por día" subtitle={`Importe de los pedidos de ${label}`} />
            <div className="px-4 py-4">
              <SalesChart data={r.days} />
            </div>
          </Card>

          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Tabs
              value={view}
              onChange={setView}
              items={[
                { value: "productos", label: "Productos", count: r.products.length },
                { value: "clientes", label: "Clientes", count: r.clients.length },
                { value: "categorias", label: "Categorías", count: r.categories.length },
                { value: "canales", label: "Medios" },
              ]}
            />
            <div className="ml-auto flex items-center gap-2">
              {view === "productos" && (
                <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="!h-8 !w-auto !text-[13px]" aria-label="Ordenar">
                  <option value="amount">Más vendidos</option>
                  <option value="margin">Menor margen primero</option>
                </Select>
              )}
              <Button size="sm" onClick={exportView} icon={<Download className="h-3.5 w-3.5" />}>
                CSV
              </Button>
            </div>
          </div>

          <Card padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">{{ productos: "Producto", clientes: "Cliente", categorias: "Categoría", canales: "Medio de recepción" }[view]}</th>
                    {view === "productos" && <th className={th}>Unidades</th>}
                    <th className={th}>Ventas</th>
                    <th className={th}>Participación</th>
                    <th className={th}>Ganancia</th>
                    <th className={th}>Margen</th>
                    <th className={cx(th, "pr-4")}>{view === "clientes" ? "Último pedido" : "Pedidos"}</th>
                  </tr>
                </thead>
                <tbody>
                  {(view === "productos" ? products : view === "clientes" ? r.clients : view === "categorias" ? r.categories : r.channels).map((x) => {
                    const name =
                      view === "canales" ? CHANNEL_LABEL[x.id as OrderChannel] : view === "productos" ? (x as (typeof products)[number]).name : (x as { name: string }).name;
                    const share = r.amount > 0 ? x.amount / r.amount : 0;
                    return (
                      <tr key={x.id} className="border-b border-line-2 last:border-0 hover:bg-surface-2">
                        <td className="px-4 py-2.5">
                          {view === "clientes" ? (
                            <Link href={clientHref(x.id)} className="font-medium hover:text-accent hover:underline">
                              {name}
                            </Link>
                          ) : (
                            <span className="font-medium">{name}</span>
                          )}
                          {view === "productos" && <span className="ml-2 font-mono text-[11px] text-ink-4">{(x as (typeof products)[number]).sku}</span>}
                        </td>
                        {view === "productos" && <td className="tabular px-3 py-2.5 text-right text-ink-2">{fmtNum(x.units)}</td>}
                        <td className="tabular px-3 py-2.5 text-right font-medium">{fmtMoney0(x.amount)}</td>
                        <td className="px-3 py-2.5">
                          <div className="ml-auto flex w-28 items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                              <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, share * 100)}%` }} />
                            </div>
                            <span className="tabular w-10 text-right text-[12px] text-ink-3">{Math.round(share * 100)} %</span>
                          </div>
                        </td>
                        <td className="tabular px-3 py-2.5 text-right text-ink-2">{fmtMoney0(x.profit)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <MarginCell m={x.margin} />
                        </td>
                        <td className="tabular px-3 py-2.5 pr-4 text-right text-ink-3">{view === "clientes" ? fmtDate((x as unknown as { last: string }).last) : x.orderCount}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line-2 px-4 py-2.5 text-[12px] text-ink-3">
              Margen = (venta − costo) ÷ venta, con el costo guardado al cargar cada pedido{r.estimatedCost ? "; en pedidos anteriores a esta versión se usa el costo actual" : ""}. En rojo, menos de 5 %.
            </p>
          </Card>
        </>
      )}
    </>
  );
}
