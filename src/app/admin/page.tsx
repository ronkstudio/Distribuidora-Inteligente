"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  FilePlus2,
  Inbox,
  PackageOpen,
  PackagePlus,
  PackageX,
  Truck,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ActivityChart } from "@/components/ActivityChart";
import { ReorderCard } from "@/components/ReorderCard";
import { NextRouteCard } from "@/components/NextRouteCard";
import { OnboardingCard } from "@/components/OnboardingCard";
import { StatusBadge } from "@/components/domain";
import { Card, CardHeader, LinkButton, PageHeader, Stat } from "@/components/ui/primitives";
import { useCloud, useDb } from "@/lib/store/StoreProvider";
import { available } from "@/lib/services/inventory";
import { orderTotals } from "@/lib/services/pricing";
import { receivables } from "@/lib/services/accounts";
import { isDeliveryOverdue } from "@/lib/services/delivery";
import { dashboardStats } from "@/lib/services/stats";
import { fmtDateTime, fmtMoney, fmtMoney0, fmtShort, orderCode, plural } from "@/lib/utils/format";
import { orderHref } from "@/lib/routes";

export default function Dashboard() {
  const db = useDb();
  const cloud = useCloud();
  const s = useMemo(() => dashboardStats(db), [db]);
  const rec = useMemo(() => receivables(db), [db]);
  const [showTable, setShowTable] = useState(false);
  const clientName = (id: string) => db.clients.find((c) => c.id === id)?.name ?? "—";
  const latest = db.orders.slice(0, 8);
  const todayRaw = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const overdue = db.orders.filter((o) => isDeliveryOverdue(o)).length;
  const alerts: { tone: "red" | "orange"; icon: React.ReactNode; text: React.ReactNode; href: string }[] = [
    ...(overdue
      ? [{ tone: "red" as const, icon: <Truck className="h-4 w-4" />, text: <><b>{overdue} {overdue === 1 ? "pedido" : "pedidos"}</b> con la fecha de entrega vencida: reprogramar o entregar</>, href: "/admin/pedidos/?entrega=vencida" }]
      : []),
    ...s.outOfStock.map((p) => ({ tone: "red" as const, icon: <PackageX className="h-4 w-4" />, text: <>Agotado: <b>{p.name} {p.size}</b></>, href: `/admin/inventario/?q=${encodeURIComponent(p.sku)}` })),
    ...s.lowStock.map((p) => ({
      tone: "orange" as const,
      icon: <Warehouse className="h-4 w-4" />,
      text: <>Stock bajo: <b>{p.name} {p.size}</b> · disponible {available(p)}, mínimo {p.minStock}</>,
      href: `/admin/inventario/?q=${encodeURIComponent(p.sku)}`,
    })),
    ...s.flagged.map(({ order, warnings }) => ({
      tone: "orange" as const,
      icon: <AlertTriangle className="h-4 w-4" />,
      text: (
        <>
          {orderCode(order.number)} · {clientName(order.clientId)} {order.status === "recibido" || order.status === "pendiente_revision" ? "necesita revisión" : "tiene avisos"}:{[...new Set(warnings.map((w) => w.message.split(":")[0]))].slice(0, 2).join(", ")}
          {warnings.length > 2 ? "…" : ""}
        </>
      ),
      href: orderHref(order.id),
    })),
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={today}
        actions={
          <>
            <LinkButton href="/admin/pedidos/?estado=pendientes" icon={<Clock className="h-4 w-4" />}>
              Ver pendientes
            </LinkButton>
            <LinkButton href="/admin/cargar" variant="primary" icon={<FilePlus2 className="h-4 w-4" />}>
              Nuevo pedido
            </LinkButton>
          </>
        }
      />

      <OnboardingCard />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pedidos recibidos hoy" value={s.todayCount} icon={<Inbox className="h-4 w-4" />} tone="blue" href="/admin/pedidos/?fecha=hoy" />
        <Stat label="Pendientes de revisión" value={s.pendingReview} sub={`${s.received} recibidos sin revisar`} icon={<Clock className="h-4 w-4" />} tone="orange" href="/admin/pedidos/?estado=pendientes" />
        <Stat label="Confirmados" value={s.confirmed} icon={<ClipboardCheck className="h-4 w-4" />} tone="blue" href="/admin/pedidos/?estado=confirmado" />
        <Stat label="En preparación / listos" value={s.preparing} icon={<PackageOpen className="h-4 w-4" />} tone="violet" href="/admin/pedidos/?estado=preparacion" />
        <Stat label="Entregados" value={s.delivered} sub="Total histórico" icon={<Truck className="h-4 w-4" />} tone="green" href="/admin/pedidos/?estado=entregado" />
        <Stat label="Total vendido hoy" value={fmtMoney0(s.soldToday)} sub="Pedidos de hoy, sin cancelados" icon={<DollarSign className="h-4 w-4" />} tone="green" />
        <Stat label="Por cobrar" value={fmtMoney0(rec.total)} sub={rec.overdue30 > 0 ? `${fmtMoney0(rec.overdue30)} con más de 30 días` : `${plural(rec.clients, "cliente")} con saldo`} icon={<Wallet className="h-4 w-4" />} tone={rec.overdue30 > 0 ? "red" : "blue"} href="/admin/cobranzas" />
        <Stat
          label="Stock bajo o agotado"
          value={s.lowStock.length + s.outOfStock.length}
          sub={`${s.outOfStock.length} agotados`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={s.outOfStock.length ? "red" : "orange"}
          href="/admin/inventario/?nivel=alerta"
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card padded={false}>
          <CardHeader
            title="Actividad de los últimos 7 días"
            subtitle="Pedidos recibidos por día (sin cancelados)"
            actions={
              <button onClick={() => setShowTable((v) => !v)} className="text-[13px] font-medium text-accent hover:underline">
                {showTable ? "Ver gráfico" : "Ver tabla"}
              </button>
            }
          />
          <div className="px-4 py-4">
            {showTable ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[12px] text-ink-3">
                    <th className="py-1.5 font-medium">Día</th>
                    <th className="py-1.5 text-right font-medium">Pedidos</th>
                    <th className="py-1.5 text-right font-medium">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {s.days.map((d) => (
                    <tr key={d.key} className="border-t border-line-2">
                      <td className="py-1.5 capitalize">{d.label}</td>
                      <td className="tabular py-1.5 text-right">{d.pedidos}</td>
                      <td className="tabular py-1.5 text-right">{fmtMoney0(d.importe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <ActivityChart data={s.days} />
            )}
          </div>
        </Card>

        <Card padded={false}>
          <CardHeader title="Alertas" subtitle={alerts.length ? `${alerts.length} situaciones para revisar` : "Sin alertas"} />
          <ul className="scroll-thin max-h-[290px] divide-y divide-line-2 overflow-y-auto">
            {alerts.length === 0 && (
              <li className="flex items-center gap-2 px-5 py-6 text-sm text-ink-3">
                <CheckCircle2 className="h-4 w-4 text-ok" /> Todo en orden.
              </li>
            )}
            {alerts.map((a, i) => (
              <li key={i}>
                <Link href={a.href} className="flex items-start gap-3 px-5 py-3 text-[13px] text-ink-2 hover:bg-surface-2">
                  <span className={a.tone === "red" ? "mt-0.5 text-bad" : "mt-0.5 text-warn"}>{a.icon}</span>
                  <span className="flex-1 leading-snug">{a.text}</span>
                  <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-4" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <Card padded={false}>
          <CardHeader
            title="Últimos pedidos"
            actions={
              <Link href="/admin/pedidos" className="text-[13px] font-medium text-accent hover:underline">
                Ver todos
              </Link>
            }
          />
          {/* Tabla en escritorio */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-2 text-left text-[12px] text-ink-3">
                  <th className="px-5 py-2.5 font-medium">Pedido</th>
                  <th className="px-3 py-2.5 font-medium">Cliente</th>
                  <th className="px-3 py-2.5 font-medium">Fecha</th>
                  <th className="px-3 py-2.5 text-right font-medium">Total</th>
                  <th className="px-3 py-2.5 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {latest.map((o) => (
                  <tr key={o.id} className="border-b border-line-2 last:border-0 hover:bg-surface-2">
                    <td className="px-5 py-2.5 font-mono text-[13px] font-medium whitespace-nowrap">
                      <Link href={orderHref(o.id)} className="text-accent hover:underline">
                        {orderCode(o.number)}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">{clientName(o.clientId)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink-3">{fmtShort(o.createdAt)}</td>
                    <td className="tabular px-3 py-2.5 text-right font-medium">{fmtMoney(orderTotals(o).total)}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={o.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Tarjetas en móvil */}
          <ul className="divide-y divide-line-2 lg:hidden">
            {latest.map((o) => (
              <li key={o.id}>
                <Link href={orderHref(o.id)} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{clientName(o.clientId)}</p>
                    <p className="text-[12px] text-ink-3">
                      {orderCode(o.number)} · {fmtDateTime(o.createdAt)} · {o.items.length} prod.
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular text-sm font-medium">{fmtMoney(orderTotals(o).total)}</span>
                    <StatusBadge status={o.status} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-6">
          <NextRouteCard />
          <ReorderCard />
        <Card padded={false}>
          <CardHeader title="Accesos rápidos" />
          <div className="grid grid-cols-2 gap-2 p-4">
            {[
              { href: "/admin/cargar", label: "Nuevo pedido", icon: FilePlus2 },
              { href: "/admin/productos/?nuevo=1", label: "Agregar producto", icon: PackagePlus },
              { href: "/admin/clientes/?nuevo=1", label: "Agregar cliente", icon: UserPlus },
              { href: "/admin/inventario", label: "Consultar inventario", icon: Warehouse },
              { href: "/admin/pedidos/?estado=pendientes", label: "Pedidos pendientes", icon: Clock },
              cloud ? { href: "/admin/clientes", label: "Enlaces de comercios", icon: Users } : { href: "/portal", label: "Abrir portal", icon: Users },
            ].map((q) => (
              <Link key={q.href} href={q.href} className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm font-medium text-ink-2 transition-colors hover:border-accent-line hover:bg-accent-soft/40 hover:text-ink">
                <q.icon className="h-4 w-4 text-accent" />
                {q.label}
              </Link>
            ))}
          </div>
        </Card>
        </div>
      </div>
    </>
  );
}
