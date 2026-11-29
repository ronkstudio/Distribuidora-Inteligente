"use client";

import { ShoppingCart, Trash2, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProductThumb } from "@/components/domain";
import { AvailabilityLabel, Stepper } from "@/components/portal/ProductCard";
import { usePortal } from "@/components/portal/PortalContext";
import { useConfirm } from "@/components/ui/Modal";
import { Button, EmptyState, Field, Input, Textarea } from "@/components/ui/primitives";
import { fmtDeadline, fmtDeliveryDay } from "@/lib/services/delivery";
import { createOrder } from "@/lib/services/orders";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtMoney } from "@/lib/utils/format";
import { uid } from "@/lib/utils/id";

export default function Cart() {
  const { view, priced, total, setQty, remove, clear, link } = usePortal();
  const { mutate } = useStore();
  const confirm = useConfirm();
  const router = useRouter();
  const [address, setAddress] = useState(view.client.address);
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const errors: Record<string, string> = {};
  if (!address.trim()) errors.address = "Indicá dónde entregamos";
  if (date && date < today) errors.date = "La fecha no puede ser anterior a hoy";
  const outOfStock = priced.filter((p) => p.availability === "sin_stock");

  const submit = async () => {
    setTouched(true);
    if (Object.keys(errors).length || priced.length === 0) return;
    const ok = await confirm({
      title: "Confirmar pedido",
      message: (
        <>
          Vas a enviar un pedido de <b>{priced.length} productos</b> por <b>{fmtMoney(total)}</b>.
          <br />
          La distribuidora lo revisa antes de confirmarlo{outOfStock.length ? "; algunos productos podrían no estar disponibles" : ""}.
        </>
      ),
      confirmLabel: "Enviar pedido",
    });
    if (!ok) return;
    const order = mutate((d) =>
      createOrder(d, {
        clientId: view.client.id,
        channel: "portal",
        status: d.settings.orders.portalInitialStatus,
        items: priced.map((x) => ({ key: uid("d"), productId: x.line.productId, presentationId: x.line.presentationId, quantity: x.line.quantity })),
        notes,
        deliveryAddress: address.trim(),
        deliveryDate: date || undefined,
        actor: `Portal: ${view.client.name}`,
      }),
    );
    if (order) {
      clear();
      router.push(link(`/pedido?o=${order.id}`));
    }
  };

  if (priced.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-surface">
        <EmptyState
          icon={<ShoppingCart className="h-5 w-5" />}
          title="Tu carrito está vacío"
          description="Buscá productos en el catálogo o repetí un pedido anterior."
          action={
            <div className="flex gap-2">
              <Link href={link(`/catalogo`)} className="flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white">
                Ir al catálogo
              </Link>
              <Link href={link(`/pedidos`)} className="flex h-9 items-center rounded-lg border border-line px-4 text-sm font-medium text-ink-2">
                Mis pedidos
              </Link>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Tu pedido</h1>
        <button
          onClick={async () => (await confirm({ title: "¿Vaciar el carrito?", confirmLabel: "Vaciar", danger: true })) && clear()}
          className="text-[13px] text-ink-3 hover:text-bad"
        >
          Vaciar carrito
        </button>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <ul className="divide-y divide-line-2 self-start overflow-hidden rounded-xl border border-line bg-surface">
          {priced.map((x) => (
            <li key={`${x.line.productId}-${x.line.presentationId}`} className="flex gap-3 p-3 sm:p-4">
              <ProductThumb product={{ image: x.image, categoryId: x.categoryId, name: x.name }} size={56} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm leading-snug font-medium">
                      {x.name} <span className="font-normal text-ink-3">{x.size}</span>
                    </p>
                    <p className="text-[12px] text-ink-3">
                      {x.presentationName} · {fmtMoney(x.price)} c/u
                    </p>
                    <AvailabilityLabel a={x.availability} />
                  </div>
                  <button onClick={() => remove(x.line.productId, x.line.presentationId)} className="rounded-md p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad" aria-label="Quitar">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <Stepper size="sm" value={x.line.quantity} onChange={(n) => setQty(x.line.productId, x.line.presentationId, n)} />
                  <span className="tabular text-sm font-semibold">{fmtMoney(x.subtotal)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="space-y-4 self-start rounded-xl border border-line bg-surface p-4 lg:sticky lg:top-20">
          <Field label="Dirección de entrega" required error={touched ? errors.address : undefined}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} invalid={touched && !!errors.address} />
          </Field>
          {view.delivery && (
            <p className="flex items-start gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-ink-2">
              <Truck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                Próximo reparto en tu zona: <b className="text-ink">{fmtDeliveryDay(view.delivery.date)}</b>. Pedí antes del {fmtDeadline(view.delivery.deadline)}.
              </span>
            </p>
          )}
          <Field label="Fecha preferida de entrega" hint={view.delivery ? "Opcional. Si no elegís, va en el próximo reparto." : "Opcional. Sujeta a confirmación."} error={touched ? errors.date : undefined}>
            <Input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Observaciones">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: si no hay una marca, enviar otra similar" className="min-h-[70px]" />
          </Field>
          {outOfStock.length > 0 && (
            <p className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[12px] text-warn">
              {outOfStock.length} producto(s) sin stock en este momento. Podés enviarlos igual: la distribuidora te confirmará la disponibilidad.
            </p>
          )}
          <div className="border-t border-line pt-3">
            <div className="flex justify-between text-sm text-ink-3">
              <span>{priced.length} productos</span>
              <span className="tabular">{priced.reduce((s, x) => s + x.line.quantity, 0)} unidades</span>
            </div>
            <div className="mt-1 flex justify-between text-lg font-semibold">
              <span>Total</span>
              <span className="tabular">{fmtMoney(total)}</span>
            </div>
            <p className="text-[11px] text-ink-3">Precios de tu lista asignada. Sin pago online: se abona según lo acordado con la distribuidora.</p>
          </div>
          <Button variant="primary" size="lg" className="w-full" onClick={submit}>
            Confirmar pedido
          </Button>
        </div>
      </div>
    </>
  );
}
