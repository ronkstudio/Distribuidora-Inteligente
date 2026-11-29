"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, Input, PageHeader, SearchInput, Select } from "@/components/ui/primitives";
import type { Tone } from "@/lib/domain/constants";
import type { AuditEntity } from "@/lib/domain/types";
import { useDb } from "@/lib/store/StoreProvider";
import { dayKey, fmtDateTime } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";
import { orderHref, clientHref } from "@/lib/routes";

const ENTITY: Record<AuditEntity, { label: string; tone: Tone }> = {
  pedido: { label: "Pedido", tone: "blue" },
  producto: { label: "Producto", tone: "violet" },
  cliente: { label: "Cliente", tone: "green" },
  inventario: { label: "Inventario", tone: "orange" },
  precio: { label: "Precios", tone: "slate" },
  cobranza: { label: "Cobranza", tone: "green" },
  configuracion: { label: "Configuración", tone: "neutral" },
  sistema: { label: "Sistema", tone: "neutral" },
};

const VIEWS: { value: string; label: string; test: (e: { entity: AuditEntity; action: string }) => boolean }[] = [
  { value: "", label: "Todos los eventos", test: () => true },
  { value: "pedidos_alta", label: "Pedidos realizados", test: (e) => e.entity === "pedido" && e.action === "alta" },
  { value: "pedidos_estado", label: "Cambios de estado", test: (e) => e.entity === "pedido" && e.action === "estado" },
  { value: "cancelados", label: "Pedidos cancelados", test: () => true },
  { value: "pedidos_mod", label: "Modificaciones de pedidos", test: (e) => e.entity === "pedido" && (e.action === "modificacion" || e.action === "baja") },
  { value: "inventario", label: "Movimientos de inventario", test: (e) => e.entity === "inventario" },
  { value: "precios", label: "Cambios de precios", test: (e) => e.entity === "precio" },
  { value: "cobranza", label: "Cobros", test: (e) => e.entity === "cobranza" },
  { value: "clientes", label: "Altas y bajas de clientes", test: (e) => e.entity === "cliente" },
  { value: "productos", label: "Modificaciones de productos", test: (e) => e.entity === "producto" },
  { value: "config", label: "Configuración y sistema", test: (e) => e.entity === "configuracion" || e.entity === "sistema" },
];

export default function HistoryPage() {
  const db = useDb();
  const [view, setView] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(150);

  const rows = useMemo(() => {
    const v = VIEWS.find((x) => x.value === view)!;
    const t = norm(q);
    return db.audit.filter((e) => {
      if (view === "cancelados") {
        if (!(e.entity === "pedido" && e.action === "estado" && e.description.endsWith("→ Cancelado"))) return false;
      } else if (!v.test(e)) return false;
      const k = dayKey(e.at);
      if (from && k < from) return false;
      if (to && k > to) return false;
      if (t && !norm(e.description).includes(t)) return false;
      return true;
    });
  }, [db.audit, view, q, from, to]);

  const link = (entity: AuditEntity, refId?: string) => {
    if (!refId) return null;
    if (entity === "pedido" && db.orders.some((o) => o.id === refId)) return orderHref(refId);
    if (entity === "cobranza" && db.clients.some((c) => c.id === refId)) return clientHref(refId);
    if (entity === "cliente" && db.clients.some((c) => c.id === refId)) return clientHref(refId);
    if (entity === "inventario" && db.orders.some((o) => o.id === refId)) return orderHref(refId);
    return null;
  };

  return (
    <>
      <PageHeader title="Historial" description="Registro de todo lo que ocurrió en la plataforma, con fecha y hora." />
      <Card padded={false}>
        <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_240px_150px_150px]">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar en el historial" />
          <Select value={view} onChange={(e) => setView(e.target.value)} aria-label="Tipo de evento">
            {VIEWS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </Select>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" />
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<History className="h-5 w-5" />} title="Sin eventos para esos filtros" />
        ) : (
          <ul className="divide-y divide-line-2">
            {rows.slice(0, limit).map((e) => {
              const href = link(e.entity, e.refId);
              return (
                <li key={e.id} className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
                  <span className="tabular w-32 shrink-0 text-[12px] text-ink-3">{fmtDateTime(e.at)}</span>
                  <span className="w-28 shrink-0">
                    <Badge tone={ENTITY[e.entity].tone}>{ENTITY[e.entity].label}</Badge>
                  </span>
                  <span className="min-w-0 flex-1 text-sm text-ink-2">
                    {href ? (
                      <Link href={href} className="hover:text-accent hover:underline">
                        {e.description}
                      </Link>
                    ) : (
                      e.description
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > limit && (
          <div className="border-t border-line-2 p-3 text-center">
            <Button size="sm" onClick={() => setLimit((l) => l + 150)}>
              Mostrar más ({rows.length - limit} restantes)
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
