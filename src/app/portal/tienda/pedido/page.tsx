"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { StatusBadge } from "@/components/domain";
import { usePortal } from "@/components/portal/PortalContext";
import { EmptyState } from "@/components/ui/primitives";
import { fmtDate, fmtDateTime, fmtMoney, orderCode } from "@/lib/utils/format";

function Confirmation() {
  const orderId = useSearchParams().get("o") ?? "";
  const { view, link } = usePortal();
  // Solo pedidos de este cliente: un id de otro cliente no se encuentra.
  const order = view.orders.find((o) => o.id === orderId);
  if (!order) return <EmptyState title="Pedido no encontrado" action={<Link href={link(`/pedidos`)} className="text-sm font-medium text-accent">Ver mis pedidos</Link>} />;
  return (
    <div className="mx-auto max-w-lg">
      <div className="rounded-2xl border border-line bg-surface p-6 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ok-soft text-ok">
          <CheckCircle2 className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-xl font-semibold">¡Pedido enviado!</h1>
        <p className="mt-1 text-sm text-ink-3">{view.business.name} lo va a revisar y confirmar. Podés seguir su estado desde “Mis pedidos”.</p>
        <div className="mt-5 rounded-xl bg-surface-2 p-4">
          <p className="text-[12px] text-ink-3">Número de pedido</p>
          <p className="font-mono text-2xl font-semibold tracking-tight">{orderCode(order.number)}</p>
          <div className="mt-2 flex justify-center">
            <StatusBadge status={order.status} />
          </div>
        </div>
        <dl className="mt-5 space-y-1.5 text-left text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-3">Fecha</dt>
            <dd>{fmtDateTime(order.createdAt)}</dd>
          </div>
          {order.deliveryDate && (
            <div className="flex justify-between">
              <dt className="text-ink-3">Entrega preferida</dt>
              <dd>{fmtDate(order.deliveryDate + "T12:00:00")}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-ink-3">Productos</dt>
            <dd>{order.items.length}</dd>
          </div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular">{fmtMoney(order.total)}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Link href={link(`/pedidos`)} className="flex h-10 items-center justify-center rounded-lg sm:flex-1 border border-line text-sm font-medium text-ink-2 hover:bg-surface-2">
            Ver mis pedidos
          </Link>
          <Link href={link(`/catalogo`)} className="flex h-10 items-center justify-center rounded-lg sm:flex-1 bg-accent text-sm font-medium text-white hover:bg-accent-hover">
            Seguir comprando
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Confirmation />
    </Suspense>
  );
}
