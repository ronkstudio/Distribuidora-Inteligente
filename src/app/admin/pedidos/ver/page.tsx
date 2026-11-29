"use client";

import {
  ArrowLeft,
  Ban,
  Banknote,
  CheckCircle2,
  ChevronRight,
  Copy,
  Lock,
  MessageSquarePlus,
  PackageCheck,
  PackageOpen,
  Pencil,
  Printer,
  Repeat,
  Save,
  Trash2,
  Truck,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { AttachmentList, FileDrop } from "@/components/Attachments";
import { OrderPaymentCard } from "@/components/OrderPaymentCard";
import { PaymentModal } from "@/components/PaymentModal";
import { orderPayment } from "@/lib/services/accounts";
import { fmtDeliveryDay } from "@/lib/services/delivery";
import { orderSummaryText } from "@/lib/services/operations";
import { useToast } from "@/components/ui/Toast";
import { CopyFallbackModal } from "@/components/CopyFallbackModal";
import { copyText } from "@/lib/utils/clipboard";
import { Money, ProductThumb, StatusBadge } from "@/components/domain";
import { OrderItemsEditor, useDraftWarnings } from "@/components/OrderItemsEditor";
import { useConfirm } from "@/components/ui/Modal";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, KeyValue, Select, Textarea, cx } from "@/components/ui/primitives";
import { CHANNEL_LABEL, LOCKED_STATUSES, STATUS_LABEL, STATUS_TRANSITIONS } from "@/lib/domain/constants";
import { ORDER_CHANNELS, type OrderStatus } from "@/lib/domain/types";
import { stockShortages } from "@/lib/services/inventory";
import {
  addOrderAttachment,
  addOrderNote,
  changeStatus,
  deleteOrder,
  releaseStockManually,
  reserveStockManually,
  updateOrderItems,
  updateOrderMeta,
  type DraftItem,
} from "@/lib/services/orders";
import { itemSubtotal, orderTotals } from "@/lib/services/pricing";
import { orderWarnings } from "@/lib/services/validation";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtDateTime, fmtMoney, orderCode } from "@/lib/utils/format";
import { clientHref, orderHref } from "@/lib/routes";

const STOCK_STATE: Record<string, { label: string; tone: "slate" | "violet" | "green" }> = {
  none: { label: "Sin reserva de stock", tone: "slate" },
  reserved: { label: "Stock reservado", tone: "violet" },
  deducted: { label: "Stock descontado", tone: "green" },
};

function OrderDetail() {
  const id = useSearchParams().get("id") ?? "";
  const { db, mutate } = useStore();
  const confirm = useConfirm();
  const router = useRouter();
  const order = db.orders.find((o) => o.id === id);
  const client = order ? db.clients.find((c) => c.id === order.clientId) : undefined;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [note, setNote] = useState("");
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const toast = useToast();
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const warnings = useMemo(() => (order ? orderWarnings(db, order) : []), [db, order]);
  const frozen = useMemo(() => Object.fromEntries((order?.items ?? []).map((i) => [i.id, i.unitPrice])), [order]);
  const draftWarnings = useDraftWarnings(order?.clientId ?? null, draft, order, frozen);

  if (!order) {
    return (
      <Card>
        <EmptyState title="Pedido no encontrado" description="Puede haber sido eliminado." action={<Link href="/admin/pedidos" className="text-sm font-medium text-accent">Volver a pedidos</Link>} />
      </Card>
    );
  }

  const totals = orderTotals(order);
  const locked = LOCKED_STATUSES.includes(order.status);
  const list = db.priceLists.find((l) => l.id === client?.priceListId);

  const startEdit = () => {
    setDraft(order.items.map((i) => ({ key: i.id, productId: i.productId, presentationId: i.presentationId, quantity: i.quantity, unitPrice: i.unitPrice })));
    setEditing(true);
  };

  const saveEdit = async () => {
    if (draftWarnings.some((w) => w.level === "error")) {
      await confirm({ title: "Hay errores para corregir", message: "Revisá las líneas marcadas en rojo (cantidad cero o producto sin identificar).", confirmLabel: "Entendido" });
      return;
    }
    const sh = stockShortages(db, draft.filter((d) => d.productId).map((d) => ({ productId: d.productId!, quantity: d.quantity, factor: db.products.find((p) => p.id === d.productId)?.presentations.find((x) => x.id === d.presentationId)?.factor ?? 1 })), order);
    if (sh.length && order.stockState === "reserved") {
      const ok = await confirm({
        title: "Stock insuficiente para la nueva reserva",
        message: <ShortageList items={sh} />,
        confirmLabel: "Guardar igualmente",
      });
      if (!ok) return;
    }
    const r = mutate((d) => updateOrderItems(d, order.id, draft), "Pedido actualizado");
    if (r) setEditing(false);
  };

  /** Cambio de estado con advertencias de stock y confirmaciones. */
  const go = async (to: OrderStatus) => {
    const needsStock = (to === "en_preparacion" || to === "listo") && order.stockState === "none";
    const delivering = to === "entregado";
    if (needsStock || delivering || to === "confirmado") {
      const sh = stockShortages(db, order.items, order);
      if (sh.length) {
        const ok = await confirm({
          title: "Stock insuficiente",
          message: (
            <>
              <ShortageList items={sh} />
              <p className="mt-3">
                {delivering
                  ? "Si continuás, el stock quedará negativo hasta registrar un ingreso o ajuste."
                  : "Podés continuar y resolverlo después (ajustar cantidades o registrar un ingreso), o volver y editar el pedido."}
              </p>
            </>
          ),
          confirmLabel: `Continuar: ${STATUS_LABEL[to]}`,
        });
        if (!ok) return;
      }
    }
    if (to === "cancelado") {
      const ok = await confirm({
        title: `¿Cancelar el pedido ${orderCode(order.number)}?`,
        message: order.stockState === "reserved" ? "Se liberará el stock reservado. El pedido quedará en el historial como cancelado." : "El pedido quedará en el historial como cancelado.",
        confirmLabel: "Cancelar pedido",
        cancelLabel: "No, volver",
        danger: true,
      });
      if (!ok) return;
    }
    if (to === "entregado") {
      const ok = await confirm({
        title: "Marcar como entregado",
        message: `Se descontará definitivamente el stock de ${order.items.length} productos. Esta acción no se puede deshacer.`,
        confirmLabel: "Marcar entregado",
      });
      if (!ok) return;
    }
    mutate((d) => changeStatus(d, order.id, to), `Pedido ${orderCode(order.number)}: ${STATUS_LABEL[to]}`);
  };

  const primary: { to: OrderStatus; label: string; icon: React.ReactNode }[] = (
    {
      recibido: [{ to: "confirmado", label: "Confirmar pedido", icon: <CheckCircle2 className="h-4 w-4" /> }],
      pendiente_revision: [{ to: "confirmado", label: "Confirmar pedido", icon: <CheckCircle2 className="h-4 w-4" /> }],
      confirmado: [{ to: "en_preparacion", label: "Pasar a preparación", icon: <PackageOpen className="h-4 w-4" /> }],
      en_preparacion: [{ to: "listo", label: "Listo para entregar", icon: <PackageCheck className="h-4 w-4" /> }],
      listo: [{ to: "entregado", label: "Marcar como entregado", icon: <Truck className="h-4 w-4" /> }],
      entregado: [],
      cancelado: [],
    } as Record<OrderStatus, { to: OrderStatus; label: string; icon: React.ReactNode }[]>
  )[order.status];
  const others = STATUS_TRANSITIONS[order.status].filter((s) => s !== "cancelado" && !primary.some((p) => p.to === s));

  return (
    <>
      <div className="mb-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <Link href="/admin/pedidos" className="inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
            <ArrowLeft className="h-3.5 w-3.5" /> Pedidos
          </Link>
          {(() => {
            // Revisión en cadena: el próximo pedido sin revisar (el más antiguo primero).
            const pending = db.orders
              .filter((o) => o.id !== order.id && (o.status === "recibido" || o.status === "pendiente_revision"))
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
            return pending.length ? (
              <Link href={orderHref(pending[0].id)} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
                Siguiente sin revisar ({pending.length}) <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            ) : null;
          })()}
        </div>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-tight">{orderCode(order.number)}</h1>
              <StatusBadge status={order.status} />
              <Badge tone={STOCK_STATE[order.stockState].tone}>{STOCK_STATE[order.stockState].label}</Badge>
            </div>
            <p className="mt-1 text-sm text-ink-3">
              {client?.name} · {fmtDateTime(order.createdAt)} · {CHANNEL_LABEL[order.channel]}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {primary.map((p) => (
              <Button key={p.to} variant={p.to === "entregado" ? "success" : "primary"} icon={p.icon} onClick={() => go(p.to)}>
                {p.label}
              </Button>
            ))}
            {others.length > 0 && (
              <Select
                value=""
                onChange={(e) => e.target.value && go(e.target.value as OrderStatus)}
                className="!h-9 !w-auto"
                aria-label="Cambiar estado"
              >
                <option value="">Cambiar estado…</option>
                {others.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
            {["confirmado", "en_preparacion", "listo"].includes(order.status) && order.stockState === "none" && (
              <Button icon={<Lock className="h-4 w-4" />} onClick={() => mutate((d) => reserveStockManually(d, order.id), "Stock reservado")}>
                Reservar stock
              </Button>
            )}
            {order.stockState === "reserved" && order.status !== "entregado" && (
              <Button
                variant="ghost"
                icon={<Undo2 className="h-4 w-4" />}
                onClick={async () => (await confirm({ title: "Liberar reserva", message: "El stock reservado volverá a estar disponible.", confirmLabel: "Liberar" })) && mutate((d) => releaseStockManually(d, order.id), "Reserva liberada")}
              >
                Liberar reserva
              </Button>
            )}
            {(() => {
              const pay = orderPayment(db, order);
              return pay && pay.due > 0 ? (
                <Button variant="success" icon={<Banknote className="h-4 w-4" />} onClick={() => setPaying(true)}>
                  Cobrar {fmtMoney(pay.due)}
                </Button>
              ) : null;
            })()}
            {order.status !== "cancelado" && (
              <Button variant="ghost" icon={<Printer className="h-4 w-4" />} onClick={() => router.push(`/imprimir/?tipo=remito&ids=${order.id}`)}>
                Remito
              </Button>
            )}
            {order.status !== "cancelado" && (
              <Button
                variant="ghost"
                icon={<Copy className="h-4 w-4" />}
                onClick={async () => {
                  const text = orderSummaryText(db, order, { statusLabel: STATUS_LABEL[order.status], deliveryLabel: order.deliveryDate ? fmtDeliveryDay(order.deliveryDate) : undefined });
                  if (await copyText(text)) toast.success("Resumen copiado: pegalo en WhatsApp o en un email al cliente");
                  else setManualCopy(text);
                }}
              >
                Copiar resumen
              </Button>
            )}
            <Button variant="ghost" icon={<Repeat className="h-4 w-4" />} onClick={() => router.push(`/admin/cargar/?repetir=${order.id}`)}>
              Repetir
            </Button>
            {STATUS_TRANSITIONS[order.status].includes("cancelado") && (
              <Button variant="danger" icon={<Ban className="h-4 w-4" />} onClick={() => go("cancelado")}>
                Cancelar
              </Button>
            )}
            {order.status === "cancelado" && (
              <Button
                variant="danger"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={async () => {
                  const ok = await confirm({ title: "Eliminar pedido", message: "Se borrará definitivamente. Esta acción no se puede deshacer.", confirmLabel: "Eliminar", danger: true });
                  if (ok && mutate((d) => deleteOrder(d, order.id), "Pedido eliminado") !== undefined) router.push("/admin/pedidos");
                }}
              >
                Eliminar
              </Button>
            )}
          </div>
        </div>
      </div>

      {warnings.length > 0 && !editing && (
        <div className="mb-5 rounded-xl border border-warn-line bg-warn-soft px-4 py-3">
          <p className="text-sm font-semibold text-warn">Este pedido necesita revisión ({warnings.length})</p>
          <ul className="mt-1.5 space-y-0.5 text-[13px] text-ink-2">
            {warnings.map((w, i) => (
              <li key={i}>
                {w.index >= 0 && <span className="font-medium">{order.items[w.index]?.productName}: </span>}
                {w.message}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-ink-3">Advertencias generadas por reglas programadas. Revisá y decidí: no bloquean el pedido.</p>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card padded={false}>
            <CardHeader
              title="Productos"
              subtitle={`${order.items.length} líneas · ${totals.units} unidades de venta`}
              actions={
                locked ? (
                  <span className="flex items-center gap-1 text-[12px] text-ink-3">
                    <Lock className="h-3.5 w-3.5" /> {order.status === "entregado" ? "Entregado: no editable" : "Cancelado: no editable"}
                  </span>
                ) : editing ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
                      Descartar
                    </Button>
                    <Button size="sm" variant="primary" icon={<Save className="h-3.5 w-3.5" />} onClick={saveEdit}>
                      Guardar cambios
                    </Button>
                  </>
                ) : (
                  <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={startEdit}>
                    Editar productos
                  </Button>
                )
              }
            />
            {editing ? (
              <>
                {!db.settings.orders.allowPriceEdit && (
                  <p className="border-b border-line-2 bg-surface-2 px-4 py-2 text-[12px] text-ink-3">
                    La edición de precios está deshabilitada en Configuración → Pedidos.
                  </p>
                )}
                <OrderItemsEditor clientId={order.clientId} items={draft} onChange={setDraft} allowPriceEdit={db.settings.orders.allowPriceEdit} order={order} frozenPrices={frozen} />
              </>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line-2 text-left text-[12px] text-ink-3">
                        <th className="px-4 py-2.5 font-medium">Producto</th>
                        <th className="px-3 py-2.5 font-medium">Presentación</th>
                        <th className="px-3 py-2.5 text-right font-medium">Cantidad</th>
                        <th className="px-3 py-2.5 text-right font-medium">Precio unit.</th>
                        <th className="px-4 py-2.5 text-right font-medium">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {order.items.map((i, idx) => {
                        const p = db.products.find((x) => x.id === i.productId);
                        const w = warnings.filter((x) => x.index === idx);
                        return (
                          <tr key={i.id} className={cx("border-b border-line-2 last:border-0", w.length > 0 && "bg-warn-soft/40")}>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                {p && <ProductThumb product={p} size={32} />}
                                <div className="min-w-0">
                                  <p className="font-medium">{i.productName}</p>
                                  <p className="text-[12px] text-ink-3">{i.sku}</p>
                                  {w.map((x, k) => (
                                    <p key={k} className="text-[12px] text-warn">
                                      {x.message}
                                    </p>
                                  ))}
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-ink-2">
                              {i.presentationName}
                              {i.factor > 1 && <span className="block text-[12px] text-ink-4">{i.factor} u. c/u</span>}
                            </td>
                            <td className="tabular px-3 py-3 text-right font-medium">{i.quantity}</td>
                            <td className="tabular px-3 py-3 text-right">
                              {fmtMoney(i.unitPrice)}
                              {Math.abs(i.unitPrice - i.listPrice) > 0.009 && <span className="block text-[11px] text-warn">lista {fmtMoney(i.listPrice)}</span>}
                            </td>
                            <td className="tabular px-4 py-3 text-right font-semibold">{fmtMoney(itemSubtotal(i))}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-line-2 md:hidden">
                  {order.items.map((i) => (
                    <li key={i.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">{i.productName}</p>
                        <p className="text-[12px] text-ink-3">
                          {i.quantity} × {i.presentationName} · {fmtMoney(i.unitPrice)}
                        </p>
                      </div>
                      <span className="tabular font-semibold">{fmtMoney(itemSubtotal(i))}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="flex flex-col items-end gap-1 border-t border-line-2 bg-surface-2 px-4 py-3 text-sm sm:rounded-b-xl">
              <div className="flex w-full max-w-xs justify-between text-ink-3">
                <span>Subtotal</span>
                <Money value={totals.subtotal} />
              </div>
              <div className="flex w-full max-w-xs items-center justify-between text-ink-3">
                <span>Descuento</span>
                {locked ? (
                  <span className="tabular">
                    {order.discountPct}% (−{fmtMoney(totals.discount)})
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      defaultValue={order.discountPct}
                      key={order.discountPct}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v !== order.discountPct) mutate((d) => updateOrderMeta(d, order.id, { discountPct: v }), "Descuento actualizado");
                      }}
                      className="tabular h-7 w-16 rounded border border-line bg-surface px-1.5 text-right text-sm"
                      aria-label="Descuento %"
                    />
                    % <span className="tabular w-24 text-right">−{fmtMoney(totals.discount)}</span>
                  </span>
                )}
              </div>
              <div className="flex w-full max-w-xs justify-between border-t border-line pt-1.5 text-base font-semibold">
                <span>Total</span>
                <Money value={totals.total} />
              </div>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader title="Observaciones" subtitle="Visibles para el equipo; se guardan con el pedido" />
            <div className="p-4">
              <Textarea value={notesDraft ?? order.notes} onChange={(e) => setNotesDraft(e.target.value)} placeholder="Ej.: entregar antes de las 10, el cliente paga en efectivo…" disabled={locked} />
              {notesDraft !== null && notesDraft !== order.notes && (
                <div className="mt-2 flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setNotesDraft(null)}>
                    Descartar
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      if (mutate((d) => updateOrderMeta(d, order.id, { notes: notesDraft }), "Observaciones guardadas")) setNotesDraft(null);
                    }}
                  >
                    Guardar observaciones
                  </Button>
                </div>
              )}
            </div>
          </Card>

          {order.sourceText && (
            <Card padded={false}>
              <CardHeader
                title="Mensaje original"
                actions={
                  <Button size="sm" variant="ghost" icon={<Copy className="h-3.5 w-3.5" />} onClick={async () => {
                      const t = order.sourceText ?? "";
                      if (await copyText(t)) toast.success("Mensaje copiado");
                      else setManualCopy(t);
                    }}
                  >
                    Copiar
                  </Button>
                }
              />
              <p className="px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">{order.sourceText}</p>
            </Card>
          )}

          <Card padded={false}>
            <CardHeader title="Archivos adjuntos" subtitle="Fotos o listas recibidas con el pedido" />
            <div className="space-y-3 p-4">
              <AttachmentList items={order.attachments} />
              <FileDrop compact label="Adjuntar foto o archivo" onFiles={(atts) => mutate((d) => atts.forEach((a) => addOrderAttachment(d, order.id, a)), "Archivo adjuntado")} />
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card padded={false}>
            <CardHeader
              title="Comprador"
              actions={
                client && (
                  <Link href={clientHref(client.id)} className="flex items-center text-[13px] font-medium text-accent hover:underline">
                    Ver perfil <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                )
              }
            />
            {client && (
              <dl className="px-5 py-3">
                <KeyValue label="Comercio">{client.name}</KeyValue>
                {client.legalName && <KeyValue label="Razón social">{client.legalName}</KeyValue>}
                {client.cuit && <KeyValue label="CUIT">{client.cuit}</KeyValue>}
                <KeyValue label="Contacto">{client.contactName}</KeyValue>
                <KeyValue label="Teléfono">
                  <a href={`tel:${client.phone}`} className="text-accent hover:underline">
                    {client.phone}
                  </a>
                </KeyValue>
                {client.email && <KeyValue label="Email">{client.email}</KeyValue>}
                <KeyValue label="Dirección">
                  {client.address}, {client.city}
                </KeyValue>
                <KeyValue label="Lista de precios">{list?.name ?? "—"}</KeyValue>
              </dl>
            )}
          </Card>

          <OrderPaymentCard order={order} />

          <Card padded={false}>
            <CardHeader title="Entrega y recepción" />
            <div className="space-y-3 p-4">
              <Field label="Fecha preferida de entrega">
                <Input type="date" defaultValue={order.deliveryDate ?? ""} key={order.deliveryDate} disabled={locked} onBlur={(e) => e.target.value !== (order.deliveryDate ?? "") && mutate((d) => updateOrderMeta(d, order.id, { deliveryDate: e.target.value }), "Fecha de entrega actualizada")} />
              </Field>
              <Field label="Dirección de entrega">
                <Input defaultValue={order.deliveryAddress ?? ""} key={order.deliveryAddress} disabled={locked} onBlur={(e) => e.target.value !== (order.deliveryAddress ?? "") && mutate((d) => updateOrderMeta(d, order.id, { deliveryAddress: e.target.value }), "Dirección actualizada")} />
              </Field>
              <Field label="Medio de recepción">
                <Select value={order.channel} disabled={locked} onChange={(e) => mutate((d) => updateOrderMeta(d, order.id, { channel: e.target.value as typeof order.channel }), "Medio actualizado")}>
                  {ORDER_CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Card>

          <Card padded={false}>
            <CardHeader title="Historial del pedido" subtitle="Cambios de estado, ediciones y notas" />
            <div className="border-b border-line-2 p-4">
              <div className="flex gap-2">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Agregar nota interna…" onKeyDown={(e) => e.key === "Enter" && note.trim() && mutate((d) => addOrderNote(d, order.id, note), "Nota agregada") !== undefined && setNote("")} />
                <Button
                  icon={<MessageSquarePlus className="h-4 w-4" />}
                  disabled={!note.trim()}
                  onClick={() => mutate((d) => addOrderNote(d, order.id, note), "Nota agregada") !== undefined && setNote("")}
                  aria-label="Agregar nota"
                />
              </div>
            </div>
            <ol className="scroll-thin max-h-[420px] overflow-y-auto px-5 py-3">
              {order.history.map((h) => (
                <li key={h.id} className="relative border-l border-line pb-4 pl-4 last:pb-1">
                  <span
                    className={cx(
                      "absolute top-1 -left-[5px] h-2.5 w-2.5 rounded-full border-2 border-surface",
                      h.type === "estado" ? "bg-accent" : h.type === "stock" ? "bg-violet" : h.type === "nota" ? "bg-warn" : h.type === "creado" ? "bg-ok" : "bg-ink-4",
                    )}
                  />
                  <p className="text-[13px] leading-snug text-ink">{h.description}</p>
                  <p className="mt-0.5 text-[11px] text-ink-3">
                    {fmtDateTime(h.at)} · {h.actor}
                  </p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      {manualCopy !== null && <CopyFallbackModal text={manualCopy} onClose={() => setManualCopy(null)} />}
      {paying && <PaymentModal clientId={order.clientId} orderId={order.id} suggested={orderPayment(db, order)?.due} onClose={() => setPaying(false)} />}
    </>
  );
}

function ShortageList({ items }: { items: { name: string; required: number; available: number; unit: string }[] }) {
  return (
    <ul className="space-y-1 rounded-lg border border-warn-line bg-warn-soft p-3 text-[13px]">
      {items.map((s) => (
        <li key={s.name}>
          <b>{s.name}</b>: necesita {s.required} {s.unit}, disponibles {s.available}
        </li>
      ))}
    </ul>
  );
}

export default function Page() {
  return (
    <Suspense>
      <OrderDetail />
    </Suspense>
  );
}
