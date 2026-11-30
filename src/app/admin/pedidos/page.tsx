"use client";

import { AlertTriangle, ArrowDownUp, ClipboardList, Download, FilePlus2, FilterX } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { BulkOrderBar } from "@/components/BulkOrderBar";
import { StatusBadge } from "@/components/domain";
import { Button, Card, EmptyState, Input, LinkButton, PageHeader, SearchInput, Select, cx } from "@/components/ui/primitives";
import { CHANNEL_LABEL, CHANNEL_SHORT, STATUS_LABEL } from "@/lib/domain/constants";
import { ORDER_CHANNELS, ORDER_STATUSES, type Order } from "@/lib/domain/types";
import { orderTotals } from "@/lib/services/pricing";
import { fmtDeliveryDay, isDeliveryOverdue } from "@/lib/services/delivery";
import { orderWarnings } from "@/lib/services/validation";
import { useDb } from "@/lib/store/StoreProvider";
import { dayKey, fmtDateTime, fmtMoney, fmtShort, orderCode, plural } from "@/lib/utils/format";
import { downloadCSV } from "@/lib/utils/csv";
import { norm } from "@/lib/utils/id";
import { orderHref } from "@/lib/routes";

const GROUPS: Record<string, { label: string; statuses: Order["status"][] }> = {
  pendientes: { label: "Pendientes (recibidos + en revisión)", statuses: ["recibido", "pendiente_revision"] },
  preparacion: { label: "En preparación + listos", statuses: ["en_preparacion", "listo"] },
  abiertos: { label: "Abiertos (sin entregar)", statuses: ["recibido", "pendiente_revision", "confirmado", "en_preparacion", "listo"] },
};

function OrdersPage() {
  const db = useDb();
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [status, setStatus] = useState(sp.get("estado") ?? "");
  const [client, setClient] = useState(sp.get("cliente") ?? "");
  const [channel, setChannel] = useState(sp.get("medio") ?? "");
  const [range, setRange] = useState(sp.get("fecha") ?? "");
  const [delivery, setDelivery] = useState(sp.get("entrega") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [sort, setSort] = useState<"fecha_desc" | "fecha_asc" | "total_desc" | "total_asc">("fecha_desc");
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const clientName = (id: string) => db.clients.find((c) => c.id === id)?.name ?? "—";

  const rows = useMemo(() => {
    const today = dayKey(new Date());
    const daysAgo = (n: number) => dayKey(new Date(Date.now() - n * 86400000));
    const nq = norm(q).replace(/^p-?0*/, "");
    let list = db.orders.map((o) => ({ o, totals: orderTotals(o), warnings: orderWarnings(db, o) }));
    list = list.filter(({ o, warnings }) => {
      if (status) {
        const g = GROUPS[status];
        if (g ? !g.statuses.includes(o.status) : o.status !== status) return false;
      }
      if (client && o.clientId !== client) return false;
      if (channel && o.channel !== channel) return false;
      const k = dayKey(o.createdAt);
      if (range === "hoy" && k !== today) return false;
      if (range === "7d" && k < daysAgo(6)) return false;
      if (range === "30d" && k < daysAgo(29)) return false;
      if (range === "rango" && ((from && k < from) || (to && k > to))) return false;
      if (delivery) {
        const tomorrow = dayKey(new Date(Date.now() + 86400000));
        if (o.status === "cancelado") return false;
        if (delivery === "vencida") {
          if (!isDeliveryOverdue(o, today)) return false;
        } else if (delivery === "sin_fecha" ? !!o.deliveryDate || o.status === "entregado" : o.deliveryDate !== (delivery === "hoy" ? today : tomorrow)) return false;
      }
      if (onlyWarnings && warnings.length === 0) return false;
      if (q) {
        const hay = norm(`${o.number} ${orderCode(o.number)} ${clientName(o.clientId)} ${o.items.map((i) => i.productName).join(" ")}`);
        if (!hay.includes(norm(q)) && !String(o.number).includes(nq)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      switch (sort) {
        case "fecha_asc":
          return a.o.createdAt.localeCompare(b.o.createdAt);
        case "total_desc":
          return b.totals.total - a.totals.total;
        case "total_asc":
          return a.totals.total - b.totals.total;
        default:
          return b.o.createdAt.localeCompare(a.o.createdAt);
      }
    });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, q, status, client, channel, range, from, to, onlyWarnings, sort, delivery]);

  const anyFilter = q || status || client || channel || range || onlyWarnings || delivery;
  const clear = () => {
    setQ("");
    setStatus("");
    setClient("");
    setChannel("");
    setRange("");
    setDelivery("");
    setFrom("");
    setTo("");
    setOnlyWarnings(false);
    router.replace("/admin/pedidos");
  };
  const total = rows.reduce((s, r) => s + (r.o.status === "cancelado" ? 0 : r.totals.total), 0);
  // Solo se conservan seleccionados los pedidos visibles con los filtros actuales.
  const visibleSel = selected.filter((id) => rows.some((r) => r.o.id === id));
  const allSel = rows.length > 0 && visibleSel.length === rows.length;
  const toggleAll = () => setSelected(allSel ? [] : rows.map((r) => r.o.id));

  const exportCsv = () => {
    downloadCSV(
      `pedidos-${dayKey(new Date())}.csv`,
      ["Pedido", "Fecha", "Cliente", "CUIT", "Localidad", "Medio", "Estado", "Productos", "Bultos", "Subtotal", "Descuento %", "Descuento", "Total", "Observaciones"],
      rows.map(({ o, totals }) => {
        const c = db.clients.find((x) => x.id === o.clientId);
        return [orderCode(o.number), fmtDateTime(o.createdAt), c?.name ?? "", c?.cuit ?? "", c?.city ?? "", CHANNEL_LABEL[o.channel], STATUS_LABEL[o.status], o.items.length, totals.units, totals.subtotal, o.discountPct, totals.discount, totals.total, o.notes];
      }),
    );
  };
  const counts = useMemo(() => Object.fromEntries(ORDER_STATUSES.map((s) => [s, db.orders.filter((o) => o.status === s).length])), [db.orders]);

  return (
    <>
      <PageHeader
        title="Pedidos"
        description={`${plural(db.orders.length, "pedido registrado", "pedidos registrados")}`}
        actions={
          <>
            <Button onClick={exportCsv} disabled={rows.length === 0} icon={<Download className="h-4 w-4" />}>
              Exportar CSV
            </Button>
            <LinkButton href="/admin/cargar" variant="primary" icon={<FilePlus2 className="h-4 w-4" />}>
              Cargar pedido
            </LinkButton>
          </>
        }
      />

      {/* Accesos por estado */}
      <div className="scroll-thin -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <button onClick={() => setStatus("")} className={cx("shrink-0 rounded-full border px-3 py-1 text-[13px]", !status ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2 hover:bg-surface-3")}>
          Todos <span className="opacity-70">{db.orders.length}</span>
        </button>
        {ORDER_STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(status === s ? "" : s)}
            className={cx("shrink-0 rounded-full border px-3 py-1 text-[13px]", status === s ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2 hover:bg-surface-3")}
          >
            {STATUS_LABEL[s]} <span className="opacity-70">{counts[s]}</span>
          </button>
        ))}
      </div>

      <Card padded={false}>
        <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <SearchInput value={q} onChange={setQ} placeholder="N° de pedido, cliente o producto" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
            <option value="">Todos los estados</option>
            {Object.entries(GROUPS).map(([k, g]) => (
              <option key={k} value={k}>
                {g.label}
              </option>
            ))}
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
          <Select value={client} onChange={(e) => setClient(e.target.value)} aria-label="Cliente">
            <option value="">Todos los clientes</option>
            {db.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Medio de recepción">
            <option value="">Todos los medios</option>
            {ORDER_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </Select>
          <Select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Fecha">
            <option value="">Cualquier fecha</option>
            <option value="hoy">Hoy</option>
            <option value="7d">Últimos 7 días</option>
            <option value="30d">Últimos 30 días</option>
            <option value="rango">Rango personalizado…</option>
          </Select>
          <Select value={delivery} onChange={(e) => setDelivery(e.target.value)} aria-label="Fecha de entrega">
            <option value="">Cualquier entrega</option>
            <option value="hoy">Se entregan hoy</option>
            <option value="manana">Se entregan mañana</option>
            <option value="vencida">Entrega vencida</option>
            <option value="sin_fecha">Abiertos sin fecha</option>
          </Select>
          {range === "rango" && (
            <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-2">
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" />
              <span className="text-ink-4">–</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" checked={onlyWarnings} onChange={(e) => setOnlyWarnings(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
              Solo con advertencias
            </label>
            <div className="flex items-center gap-1.5 text-[13px] text-ink-3">
              <ArrowDownUp className="h-3.5 w-3.5" />
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="bg-transparent text-ink-2 focus:outline-none" aria-label="Ordenar">
                <option value="fecha_desc">Más recientes</option>
                <option value="fecha_asc">Más antiguos</option>
                <option value="total_desc">Mayor importe</option>
                <option value="total_asc">Menor importe</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-[13px] text-ink-2 lg:hidden">
              <input type="checkbox" checked={allSel} onChange={toggleAll} className="h-4 w-4 accent-[var(--color-accent)]" />
              Seleccionar todos
            </label>
            <span className="ml-auto text-[13px] text-ink-3">
              {rows.length} resultados · <span className="tabular font-medium text-ink-2">{fmtMoney(total)}</span>
            </span>
            {anyFilter && (
              <Button size="sm" variant="ghost" onClick={clear} icon={<FilterX className="h-3.5 w-3.5" />}>
                Limpiar filtros
              </Button>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No hay pedidos con esos filtros" description="Probá cambiar o limpiar los filtros." />
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                    <th className="w-10 py-2.5 pl-4">
                      <input type="checkbox" checked={allSel} onChange={toggleAll} aria-label="Seleccionar todos" className="h-4 w-4 accent-[var(--color-accent)]" />
                    </th>
                    <th className="px-3 py-2.5 font-medium">Pedido</th>
                    <th className="px-3 py-2.5 font-medium">Cliente</th>
                    <th className="px-3 py-2.5 font-medium">Fecha</th>
                    <th className="px-3 py-2.5 font-medium">Entrega</th>
                    <th className="px-3 py-2.5 font-medium">Medio</th>
                    <th className="px-3 py-2.5 text-right font-medium">Productos</th>
                    <th className="px-3 py-2.5 text-right font-medium">Total</th>
                    <th className="px-3 py-2.5 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ o, totals, warnings }) => (
                    <tr key={o.id} className={cx("cursor-pointer border-b border-line-2 last:border-0 hover:bg-surface-2", visibleSel.includes(o.id) && "bg-accent-soft")} onClick={() => router.push(orderHref(o.id))}>
                      <td className="w-10 py-3 pl-4" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={visibleSel.includes(o.id)} onChange={() => toggle(o.id)} aria-label={`Seleccionar ${orderCode(o.number)}`} className="h-4 w-4 accent-[var(--color-accent)]" />
                      </td>
                      <td className="px-3 py-3">
                        <span className="font-mono text-[13px] font-medium whitespace-nowrap text-accent">{orderCode(o.number)}</span>
                      </td>
                      <td className="px-3 py-3 font-medium">{clientName(o.clientId)}</td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink-3">{fmtShort(o.createdAt)}</td>
                      <td className={cx("px-3 py-3 whitespace-nowrap", isDeliveryOverdue(o) ? "font-medium text-bad" : "text-ink-3")} title={isDeliveryOverdue(o) ? "Fecha de entrega vencida: reprogramar o entregar" : undefined}>
                        {o.deliveryDate && o.status !== "cancelado" ? fmtDeliveryDay(o.deliveryDate) : "—"}
                        {isDeliveryOverdue(o) && <span className="ml-1 text-[11px]">· vencida</span>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink-3">{CHANNEL_SHORT[o.channel]}</td>
                      <td className="tabular px-3 py-3 text-right">{o.items.length}</td>
                      <td className="tabular px-3 py-3 text-right font-medium">{fmtMoney(totals.total)}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={o.status} />
                          {warnings.length > 0 && (
                            <span title={warnings.map((w) => w.message).join("\n")} className="flex items-center gap-1 text-[12px] text-warn">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              {warnings.length}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line-2 lg:hidden">
              {rows.map(({ o, totals, warnings }) => (
                <li key={o.id} className={cx("flex items-start", visibleSel.includes(o.id) && "bg-accent-soft")}>
                  <label className="flex items-center py-3.5 pr-1 pl-4">
                    <input type="checkbox" checked={visibleSel.includes(o.id)} onChange={() => toggle(o.id)} aria-label={`Seleccionar ${orderCode(o.number)}`} className="h-4 w-4 accent-[var(--color-accent)]" />
                  </label>
                  <Link href={orderHref(o.id)} className="block min-w-0 flex-1 py-3 pr-4 pl-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{clientName(o.clientId)}</p>
                        <p className="text-[12px] text-ink-3">
                          {orderCode(o.number)} · {fmtDateTime(o.createdAt)}
                        </p>
                        <p className="text-[12px] text-ink-3">
                          {CHANNEL_LABEL[o.channel]} · {plural(o.items.length, "producto")}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="tabular text-sm font-semibold">{fmtMoney(totals.total)}</span>
                        <StatusBadge status={o.status} />
                        {warnings.length > 0 && (
                          <span className="flex items-center gap-1 text-[12px] text-warn">
                            <AlertTriangle className="h-3.5 w-3.5" /> {warnings.length} advertencias
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {visibleSel.length > 0 && (
        <>
          <div className="h-24" aria-hidden />
          <BulkOrderBar ids={visibleSel} onClear={() => setSelected([])} />
        </>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <OrdersPage />
    </Suspense>
  );
}
