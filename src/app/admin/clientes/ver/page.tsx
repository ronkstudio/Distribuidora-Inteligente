"use client";

import { ArrowLeft, ExternalLink, FilePlus2, Mail, MapPin, Pencil, Phone, Printer, Repeat } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ClientAccountCard } from "@/components/ClientAccountCard";
import { ClientForm } from "@/components/ClientForm";
import { ProductThumb, StatusBadge } from "@/components/domain";
import { Modal } from "@/components/ui/Modal";
import { Badge, Button, Card, CardHeader, EmptyState, KeyValue, LinkButton, Select, Stat } from "@/components/ui/primitives";
import type { Order } from "@/lib/domain/types";
import { setClientPriceList } from "@/lib/services/catalog";
import { itemSubtotal, orderTotals } from "@/lib/services/pricing";
import { clientStats } from "@/lib/services/stats";
import { useStore } from "@/lib/store/StoreProvider";
import { PortalLinkCard } from "@/components/PortalLinkCard";
import { fmtDate, fmtDateTime, fmtMoney, fmtMoney0, fmtRelative, orderCode, unitPlural } from "@/lib/utils/format";
import { orderHref, portalHref } from "@/lib/routes";

function ClientProfile() {
  const id = useSearchParams().get("id") ?? "";
  const { db, mutate, cloud } = useStore();
  const router = useRouter();
  const client = db.clients.find((c) => c.id === id);
  const stats = useMemo(() => (client ? clientStats(db, client.id) : null), [db, client]);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<Order | null>(null);

  if (!client || !stats) {
    return (
      <Card>
        <EmptyState title="Cliente no encontrado" action={<Link href="/admin/clientes" className="text-sm font-medium text-accent">Volver a clientes</Link>} />
      </Card>
    );
  }
  const list = db.priceLists.find((l) => l.id === client.priceListId);

  return (
    <>
      <Link href="/admin/clientes" className="mb-3 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Clientes
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{client.name}</h1>
            {client.active ? <Badge tone="green">Activo</Badge> : <Badge>Inactivo</Badge>}
          </div>
          <p className="mt-1 text-sm text-ink-3">
            Cliente desde {fmtDate(client.createdAt)} · {list?.name}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
            Editar
          </Button>
          {!cloud && (
            <LinkButton href={portalHref(client.id)} icon={<ExternalLink className="h-4 w-4" />}>
              Ver su portal
            </LinkButton>
          )}
          <LinkButton href={`/imprimir/?tipo=lista&cliente=${client.id}`} icon={<Printer className="h-4 w-4" />}>
            Su lista de precios
          </LinkButton>
          <LinkButton href={`/admin/cargar/?cliente=${client.id}`} variant="primary" icon={<FilePlus2 className="h-4 w-4" />}>
            Nuevo pedido
          </LinkButton>
        </div>
      </div>

      {cloud && (
        <div className="mb-6">
          <PortalLinkCard client={client} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pedidos realizados" value={stats.count} sub="Sin contar cancelados" />
        <Stat label="Importe total comprado" value={fmtMoney0(stats.total)} />
        <Stat label="Promedio por pedido" value={fmtMoney0(stats.average)} />
        <Stat
          label="Frecuencia de compra"
          value={stats.frequencyDays ? `Cada ${stats.frequencyDays} días` : "—"}
          sub={stats.lastOrder ? `Último pedido ${fmtRelative(stats.lastOrder.createdAt)}` : "Sin pedidos"}
        />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <ClientAccountCard clientId={client.id} />
          <Card padded={false}>
            <CardHeader title="Historial de compras" subtitle="Abrí un pedido para ver el detalle o repetirlo con precios vigentes" />
            {stats.orders.length === 0 ? (
              <EmptyState title="Todavía no hay pedidos" />
            ) : (
              <ul className="divide-y divide-line-2">
                {stats.orders.map((o) => (
                  <li key={o.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <button onClick={() => setView(o)} className="min-w-0 text-left">
                      <p className="flex items-center gap-2 text-sm">
                        <span className="font-mono font-medium">{orderCode(o.number)}</span>
                        <StatusBadge status={o.status} />
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-ink-3">
                        {fmtDateTime(o.createdAt)} · {o.items.map((i) => i.productName).join(", ")}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="tabular text-sm font-semibold">{fmtMoney(orderTotals(o).total)}</span>
                      <Button size="sm" icon={<Repeat className="h-3.5 w-3.5" />} onClick={() => router.push(`/admin/cargar/?repetir=${o.id}`)}>
                        Repetir pedido
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card padded={false}>
            <CardHeader title="Productos que compra habitualmente" />
            {stats.topProducts.length === 0 ? (
              <EmptyState title="Sin datos todavía" />
            ) : (
              <ul className="grid gap-px bg-line-2 sm:grid-cols-2">
                {stats.topProducts.map((t) => {
                  const p = db.products.find((x) => x.id === t.productId);
                  return (
                    <li key={t.productId} className="flex items-center gap-3 bg-surface px-4 py-3">
                      {p && <ProductThumb product={p} size={34} />}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{t.name}</p>
                        <p className="text-[12px] text-ink-3">
                          En {t.times} {t.times === 1 ? "pedido" : "pedidos"} · {Math.round(t.units / t.times)} {p ? unitPlural(Math.round(t.units / t.times), p.baseUnit) : "u."} promedio
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card padded={false}>
            <CardHeader title="Datos generales" />
            <dl className="px-5 py-3">
              {client.legalName && <KeyValue label="Razón social">{client.legalName}</KeyValue>}
              {client.cuit && <KeyValue label="CUIT">{client.cuit}</KeyValue>}
              <KeyValue label="Contacto">{client.contactName}</KeyValue>
              <KeyValue label="Alta">{fmtDate(client.createdAt)}</KeyValue>
            </dl>
            <div className="space-y-2 border-t border-line-2 px-5 py-3 text-sm">
              <a href={`tel:${client.phone}`} className="flex items-center gap-2 text-ink-2 hover:text-accent">
                <Phone className="h-4 w-4 text-ink-4" /> {client.phone}
              </a>
              {client.email && (
                <a href={`mailto:${client.email}`} className="flex items-center gap-2 text-ink-2 hover:text-accent">
                  <Mail className="h-4 w-4 text-ink-4" /> {client.email}
                </a>
              )}
              <p className="flex items-center gap-2 text-ink-2">
                <MapPin className="h-4 w-4 text-ink-4" /> {client.address}, {client.city}
              </p>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader title="Lista de precios" subtitle="Se aplica a los pedidos nuevos. Los anteriores conservan sus precios." />
            <div className="p-4">
              <Select value={client.priceListId} onChange={(e) => mutate((d) => setClientPriceList(d, client.id, e.target.value), "Lista de precios actualizada")}>
                {db.priceLists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
              <Link href={`/admin/listas/?lista=${client.priceListId}`} className="mt-2 inline-block text-[13px] font-medium text-accent hover:underline">
                Ver precios de la lista
              </Link>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader title="Observaciones internas" />
            <p className="px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">{client.notes || <span className="text-ink-4">Sin observaciones.</span>}</p>
          </Card>
        </div>
      </div>

      {editing && <ClientForm open client={client} onClose={() => setEditing(false)} />}

      <Modal
        open={!!view}
        onClose={() => setView(null)}
        size="lg"
        title={view ? `Pedido ${orderCode(view.number)}` : ""}
        description={view ? `${fmtDateTime(view.createdAt)}` : undefined}
        footer={
          view && (
            <>
              <LinkButton href={orderHref(view.id)}>Abrir pedido</LinkButton>
              <Button variant="primary" icon={<Repeat className="h-4 w-4" />} onClick={() => router.push(`/admin/cargar/?repetir=${view.id}`)}>
                Repetir pedido
              </Button>
            </>
          )
        }
      >
        {view && (
          <>
            <div className="mb-3">
              <StatusBadge status={view.status} />
            </div>
            <table className="w-full text-sm">
              <tbody>
                {view.items.map((i) => (
                  <tr key={i.id} className="border-b border-line-2">
                    <td className="py-2">
                      {i.productName}
                      <span className="block text-[12px] text-ink-3">
                        {i.quantity} × {i.presentationName} · {fmtMoney(i.unitPrice)}
                      </span>
                    </td>
                    <td className="tabular py-2 text-right font-medium">{fmtMoney(itemSubtotal(i))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-right text-base font-semibold">Total {fmtMoney(orderTotals(view).total)}</p>
            <p className="mt-1 text-right text-[12px] text-ink-3">Precios registrados al momento del pedido.</p>
          </>
        )}
      </Modal>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ClientProfile />
    </Suspense>
  );
}
