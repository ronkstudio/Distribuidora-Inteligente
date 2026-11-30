"use client";

import { ChevronDown, ClipboardList, Repeat } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { StatusBadge } from "@/components/domain";
import { usePortal } from "@/components/portal/PortalContext";
import { useConfirm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { EmptyState, cx } from "@/components/ui/primitives";
import { CLIENT_CANCELLABLE } from "@/lib/services/orders";
import { usePortalActions } from "@/components/portal/PortalBackend";
import { ContactButton } from "@/components/portal/ContactButton";
import type { PortalOrder } from "@/lib/services/portal";
import { fmtDateTime, fmtMoney, orderCode, plural } from "@/lib/utils/format";

function MyOrders() {
  const { view, link, replace, add, cart } = usePortal();
  const { cancelOrder } = usePortalActions();
  const router = useRouter();
  const sp = useSearchParams();
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const handled = useRef(false);

  /** El comercio puede cancelar mientras la distribuidora no lo confirmó. */
  const cancel = async (o: PortalOrder) => {
    const ok = await confirm({ title: `¿Cancelar el pedido ${orderCode(o.number)}?`, message: "La distribuidora todavía no lo confirmó, así que se cancela en el momento.", confirmLabel: "Cancelar pedido", cancelLabel: "No, volver", danger: true });
    if (ok) await cancelOrder(view.client.id, o.id);
  };

  /** Repetir: carga los mismos productos en el carrito con precios vigentes. */
  const repeat = async (o: PortalOrder) => {
    const lines = o.items.filter((i) => view.products.some((p) => p.id === i.productId && p.presentations.some((x) => x.id === i.presentationId)));
    const missing = o.items.length - lines.length;
    if (cart.length > 0) {
      const ok = await confirm({
        title: "Tu carrito ya tiene productos",
        message: "¿Querés reemplazarlo por los productos de este pedido o sumarlos a lo que ya tenés?",
        confirmLabel: "Reemplazar carrito",
        cancelLabel: "Sumar al carrito",
      });
      if (ok) replace(lines.map((i) => ({ productId: i.productId, presentationId: i.presentationId, quantity: i.quantity })));
      else lines.forEach((i) => add(i.productId, i.presentationId, i.quantity));
    } else {
      replace(lines.map((i) => ({ productId: i.productId, presentationId: i.presentationId, quantity: i.quantity })));
    }
    toast.info(`Productos cargados con los precios vigentes${missing ? ` (${missing} ya no están disponibles)` : ""}. Revisá cantidades antes de confirmar.`);
    router.push(link(`/carrito`));
  };

  useEffect(() => {
    const id = sp.get("repetir");
    if (!id || handled.current) return;
    handled.current = true;
    const o = view.orders.find((x) => x.id === id);
    if (o) repeat(o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, view.orders]);

  if (view.orders.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface">
        <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="Todavía no hiciste pedidos" action={<Link href={link(`/catalogo`)} className="text-sm font-medium text-accent">Ir al catálogo</Link>} />
      </div>
    );
  }

  return (
    <>
      <h1 className="mb-4 text-xl font-semibold">Mis pedidos</h1>
      <div className="mb-4 rounded-xl border border-line bg-surface p-4">
        <p className="text-[13px] text-ink-3">Saldo de tu cuenta</p>
        <p className="tabular text-xl font-semibold">
          {view.account.balance > 0.009 ? fmtMoney(view.account.balance) : view.account.balance < -0.009 ? `${fmtMoney(-view.account.balance)} a favor` : "Al día"}
        </p>
        {view.account.unpaid.length > 0 ? (
          <p className="mt-1 text-[13px] text-ink-2">
            Pendiente: {view.account.unpaid.map((u) => `${orderCode(u.number)} (${fmtMoney(u.due)})`).join(", ")}. Coordiná el pago con {view.business.name}.
          </p>
        ) : (
          <p className="mt-1 text-[13px] text-ink-3">No tenés entregas pendientes de pago.</p>
        )}
      </div>
      <ul className="space-y-3">
        {view.orders.map((o) => (
          <li key={o.id} className="overflow-hidden rounded-xl border border-line bg-surface">
            <button onClick={() => setOpen(open === o.id ? null : o.id)} className="flex w-full items-center gap-3 p-4 text-left" aria-expanded={open === o.id}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{orderCode(o.number)}</span>
                  <StatusBadge status={o.status} />
                </div>
                <p className="mt-0.5 text-[12px] text-ink-3">
                  {fmtDateTime(o.createdAt)} · {plural(o.items.length, "producto")}
                </p>
              </div>
              <span className="tabular text-sm font-semibold">{fmtMoney(o.total)}</span>
              <ChevronDown className={cx("h-4 w-4 text-ink-4 transition-transform", open === o.id && "rotate-180")} />
            </button>
            {open === o.id && (
              <div className="border-t border-line-2 bg-surface-2 px-4 py-3">
                <ul className="space-y-1.5 text-sm">
                  {o.items.map((i, k) => (
                    <li key={k} className="flex justify-between gap-3">
                      <span className="min-w-0">
                        {i.quantity} × {i.productName} <span className="text-ink-3">({i.presentationName})</span>
                      </span>
                      <span className="tabular shrink-0 text-ink-2">{fmtMoney(i.unitPrice * i.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-ink-3">Precios al momento del pedido.</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <button onClick={() => repeat(o)} className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-accent text-sm font-medium text-white hover:bg-accent-hover sm:w-auto sm:px-4">
                  <Repeat className="h-4 w-4" /> Repetir este pedido
                </button>
                  {CLIENT_CANCELLABLE.includes(o.status) && (
                    <button onClick={() => cancel(o)} className="flex h-9 w-full items-center justify-center rounded-lg border border-bad-line bg-surface text-sm font-medium text-bad hover:bg-bad-soft sm:w-auto sm:px-4">
                      Cancelar pedido
                    </button>
                  )}
                  <ContactButton variant="link" subject={`Sobre el pedido ${orderCode(o.number)}.`} />
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <MyOrders />
    </Suspense>
  );
}
