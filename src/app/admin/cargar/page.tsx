"use client";

import { AlertTriangle, ClipboardPaste, FileImage, Info, Keyboard, ListChecks, Repeat, Wand2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AttachmentList, AttachmentPreview, FileDrop } from "@/components/Attachments";
import { Money } from "@/components/domain";
import { OrderItemsEditor, draftTotals, useDraftWarnings } from "@/components/OrderItemsEditor";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { Badge, Button, Card, CardHeader, Field, Input, PageHeader, Select, Tabs, Textarea, cx } from "@/components/ui/primitives";
import { CHANNEL_LABEL } from "@/lib/domain/constants";
import { ORDER_CHANNELS, type Attachment, type OrderChannel } from "@/lib/domain/types";
import { createOrder, repeatOrderDraft, type DraftItem } from "@/lib/services/orders";
import { parseOrderText } from "@/lib/services/parser";
import { priceForClient } from "@/lib/services/pricing";
import { creditWarning } from "@/lib/services/validation";
import { fmtDeliveryDay, nextDelivery } from "@/lib/services/delivery";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtMoney, orderCode } from "@/lib/utils/format";
import { orderHref } from "@/lib/routes";

type Mode = "manual" | "texto" | "archivo";
const EXAMPLE = "Hola, mandame 5 aceites de 900 ml, 2 cajas de fideos, 10 paquetes de yerba y 3 lavandinas de 2 litros. Gracias.";

function LoadOrder() {
  const { db, mutate } = useStore();
  const router = useRouter();
  const sp = useSearchParams();
  const confirm = useConfirm();
  const initialMode = (["manual", "texto", "archivo"] as const).find((m) => m === sp.get("modo")) ?? "manual";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [clientId, setClientId] = useState<string>(sp.get("cliente") ?? "");
  const [channel, setChannel] = useState<OrderChannel>(initialMode === "texto" ? "whatsapp" : initialMode === "archivo" ? "foto" : "telefono");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [text, setText] = useState(sp.get("ejemplo") === "1" ? EXAMPLE : "");
  const [parsedFrom, setParsedFrom] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [notes, setNotes] = useState("");
  const [discount, setDiscount] = useState(0);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [repeatOf, setRepeatOf] = useState<string | null>(null);
  const loadedRepeat = useRef(false);

  // "Repetir pedido anterior": mismo detalle con precios vigentes, siempre pasa por revisión.
  useEffect(() => {
    const rid = sp.get("repetir");
    if (!rid || loadedRepeat.current) return;
    loadedRepeat.current = true;
    const prev = db.orders.find((o) => o.id === rid);
    if (!prev) return;
    setClientId(prev.clientId);
    setItems(repeatOrderDraft(db, rid));
    setRepeatOf(rid);
    setChannel(prev.channel === "portal" ? "telefono" : prev.channel);
    setNotes(`Repetición del pedido ${orderCode(prev.number)}`);
  }, [sp, db]);

  const client = db.clients.find((c) => c.id === clientId);
  const itemWarnings = useDraftWarnings(clientId || null, items);
  const totals = draftTotals(db, clientId || null, items, discount);
  const credit = creditWarning(db, clientId || null, totals.total);
  const warnings = credit ? [...itemWarnings, credit] : itemWarnings;
  const errors = warnings.filter((w) => w.level === "error");
  const priceList = db.priceLists.find((l) => l.id === client?.priceListId);
  const suggested = clientId ? nextDelivery(db, clientId) : undefined;
  const repeatOrder = repeatOf ? db.orders.find((o) => o.id === repeatOf) : undefined;

  const switchMode = (m: Mode) => {
    setMode(m);
    if (m === "texto" && channel === "telefono") setChannel("whatsapp");
    if (m === "archivo") setChannel("foto");
  };

  const interpret = async () => {
    if (!text.trim()) return;
    if (items.length > 0) {
      const ok = await confirm({ title: "Reemplazar productos", message: "La lista de revisión ya tiene productos. ¿Reemplazarlos por el resultado del intérprete?", confirmLabel: "Reemplazar" });
      if (!ok) return;
    }
    const lines = parseOrderText(text, db.products, (id) => db.categories.find((c) => c.id === id)?.name ?? "");
    setItems(lines);
    setParsedFrom(text);
  };

  const stats = useMemo(() => {
    const c = { identificado: 0, revisar: 0, pendiente: 0 };
    items.forEach((i) => i.raw && (c[i.matchStatus ?? "pendiente"] += 1));
    return c;
  }, [items]);

  const canReview = !!clientId && items.length > 0;

  const create = (status: "pendiente_revision" | "confirmado") => {
    const order = mutate(
      (d) =>
        createOrder(d, {
          clientId,
          channel,
          items,
          notes,
          discountPct: discount,
          status,
          sourceText: parsedFrom ?? undefined,
          attachments,
          deliveryDate: deliveryDate || undefined,
        }),
      "Pedido creado",
    );
    if (order) router.push(orderHref(order.id));
  };

  return (
    <>
      <PageHeader title="Cargar pedido" description="Registrá pedidos recibidos por teléfono, WhatsApp, texto, foto o archivo. Todos terminan en la misma revisión." />

      {repeatOrder && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-accent-line bg-accent-soft px-4 py-3 text-sm">
          <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
          <p className="text-ink-2">
            Repitiendo el pedido <b className="font-mono">{orderCode(repeatOrder.number)}</b>: mismos productos y cantidades, con <b>precios de la lista vigente</b> ({priceList?.name}). Revisá y ajustá antes de crear.
          </p>
        </div>
      )}

      <Tabs<Mode>
        value={mode}
        onChange={switchMode}
        className="mb-5"
        items={[
          { value: "manual", label: "Carga manual", icon: <Keyboard className="h-4 w-4" /> },
          { value: "texto", label: "Pegar pedido en texto", icon: <ClipboardPaste className="h-4 w-4" /> },
          { value: "archivo", label: "Foto o archivo", icon: <FileImage className="h-4 w-4" /> },
        ]}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {mode === "texto" && (
            <Card padded={false}>
              <CardHeader
                title="Mensaje recibido"
                subtitle="Pegá el texto tal como llegó. El intérprete local busca coincidencias con el catálogo."
                actions={
                  <Button size="sm" variant="ghost" onClick={() => setText(EXAMPLE)}>
                    Usar ejemplo
                  </Button>
                }
              />
              <div className="p-4">
                <Textarea value={text} onChange={(e) => setText(e.target.value)} className="min-h-[150px] font-mono text-[13px]" placeholder={`Ej.: ${EXAMPLE}`} />
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-start gap-2 text-[12px] leading-snug text-ink-3">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Interpretación por reglas (cantidades, presentaciones como caja o pack, medidas y nombres del catálogo). No usa inteligencia artificial: siempre revisá el resultado.
                  </p>
                  <Button variant="primary" icon={<Wand2 className="h-4 w-4" />} onClick={interpret} disabled={!text.trim()}>
                    Interpretar mensaje
                  </Button>
                </div>
                {parsedFrom !== null && (
                  <div className="mt-3 flex flex-wrap gap-2 text-[12px]">
                    <Badge tone="green">{stats.identificado} identificados</Badge>
                    <Badge tone="orange">{stats.revisar} para revisar</Badge>
                    <Badge tone="red">{stats.pendiente} pendientes de identificación</Badge>
                  </div>
                )}
              </div>
            </Card>
          )}

          {mode === "archivo" && (
            <Card padded={false}>
              <CardHeader title="Foto o archivo del pedido" subtitle="Consultá la imagen y cargá los productos manualmente en la revisión de abajo." />
              <div className="space-y-4 p-4">
                {attachments.length === 0 ? (
                  <FileDrop onFiles={(a) => setAttachments((x) => [...x, ...a])} />
                ) : (
                  <>
                    <div className="rounded-lg border border-line bg-surface-2 p-2">
                      <AttachmentPreview a={attachments[0]} className="max-h-[420px]" />
                    </div>
                    <AttachmentList items={attachments} onRemove={(id) => setAttachments((x) => x.filter((a) => a.id !== id))} />
                    <FileDrop compact label="Agregar otro archivo" onFiles={(a) => setAttachments((x) => [...x, ...a])} />
                  </>
                )}
                <p className="flex items-start gap-2 text-[12px] text-ink-3">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Esta versión no lee automáticamente la escritura (sin OCR). El archivo queda guardado con el pedido en este navegador.
                </p>
              </div>
            </Card>
          )}

          <Card padded={false}>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <ListChecks className="h-4 w-4 text-accent" /> Revisión del pedido
                </span>
              }
              subtitle={client ? `Precios de ${priceList?.name ?? "lista general"} para ${client.name}` : "Seleccioná un cliente para ver sus precios"}
            />
            <OrderItemsEditor clientId={clientId || null} items={items} onChange={setItems} allowPriceEdit={db.settings.orders.allowPriceEdit} showSource={mode === "texto" || items.some((i) => i.raw)} />
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <Card padded={false}>
            <CardHeader title="Datos del pedido" />
            <div className="space-y-3 p-4">
              <Field label="Cliente" required>
                <Select value={clientId} onChange={(e) => setClientId(e.target.value)} invalid={!clientId && items.length > 0}>
                  <option value="">Seleccionar cliente…</option>
                  {db.clients
                    .filter((c) => c.active || c.id === clientId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </Field>
              {client && (
                <p className="-mt-1 text-[12px] text-ink-3">
                  {client.contactName} · {client.phone} · {priceList?.name}
                </p>
              )}
              <Field label="Medio de recepción">
                <Select value={channel} onChange={(e) => setChannel(e.target.value as OrderChannel)}>
                  {ORDER_CHANNELS.filter((c) => c !== "portal").map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Fecha de entrega" hint={suggested && !deliveryDate ? `Si la dejás vacía: próximo reparto de su zona, ${fmtDeliveryDay(suggested.date)}` : undefined}>
                <Input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
              </Field>
              <Field label="Observaciones">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Indicaciones de entrega, pago, reemplazos…" />
              </Field>
              {mode !== "archivo" && (
                <details className="text-[13px]">
                  <summary className="cursor-pointer text-ink-3 hover:text-ink">Adjuntar archivo ({attachments.length})</summary>
                  <div className="mt-2 space-y-2">
                    <AttachmentList items={attachments} onRemove={(id) => setAttachments((x) => x.filter((a) => a.id !== id))} />
                    <FileDrop compact onFiles={(a) => setAttachments((x) => [...x, ...a])} />
                  </div>
                </details>
              )}
            </div>
          </Card>

          <Card>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-ink-3">
                <span>Productos</span>
                <span className="tabular">{items.length}</span>
              </div>
              <div className="flex justify-between text-ink-3">
                <span>Subtotal</span>
                <Money value={totals.subtotal} />
              </div>
              <div className="flex items-center justify-between text-ink-3">
                <span>Descuento %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={discount}
                  onChange={(e) => setDiscount(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                  className="tabular h-7 w-16 rounded border border-line bg-surface px-1.5 text-right text-sm"
                  aria-label="Descuento %"
                />
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <span>Total</span>
                <Money value={totals.total} />
              </div>
            </div>
            {warnings.length > 0 && (
              <p className={cx("mt-3 flex items-center gap-1.5 text-[13px]", errors.length ? "text-bad" : "text-warn")}>
                <AlertTriangle className="h-4 w-4" />
                {errors.length ? `${errors.length} errores para corregir` : `${warnings.length} advertencias para revisar`}
              </p>
            )}
            <Button variant="primary" size="lg" className="mt-4 w-full" disabled={!canReview} onClick={() => setReviewOpen(true)}>
              Revisar y crear pedido
            </Button>
            {!canReview && <p className="mt-2 text-center text-[12px] text-ink-3">{!clientId ? "Falta seleccionar el cliente." : "Agregá al menos un producto."}</p>}
          </Card>
        </div>
      </div>

      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        size="lg"
        title="Revisión final"
        description={client ? `${client.name} · ${CHANNEL_LABEL[channel]}` : undefined}
        footer={
          <>
            <Button onClick={() => setReviewOpen(false)}>Seguir editando</Button>
            <Button disabled={errors.length > 0} onClick={() => create("pendiente_revision")}>
              Crear como pendiente de revisión
            </Button>
            <Button variant="primary" disabled={errors.length > 0} onClick={() => create("confirmado")}>
              Crear y confirmar
            </Button>
          </>
        }
      >
        {errors.length > 0 && (
          <div className="mb-4 rounded-lg border border-bad-line bg-bad-soft px-3 py-2 text-[13px] text-bad">
            Hay {errors.length} errores (productos sin identificar o cantidades en cero). Corregilos para poder crear el pedido.
          </div>
        )}
        {warnings.length > errors.length && (
          <div className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[13px] text-ink-2">
            <p className="font-semibold text-warn">Advertencias detectadas</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {warnings
                .filter((w) => w.level === "warning")
                .map((w, i) => {
                  const p = w.index >= 0 ? db.products.find((x) => x.id === items[w.index]?.productId) : undefined;
                  return (
                    <li key={i}>
                      {p && <b>{p.name}: </b>}
                      {w.message}
                    </li>
                  );
                })}
            </ul>
            <p className="mt-1.5 text-[12px] text-ink-3">Podés crear el pedido igualmente: queda registrado y la decisión es tuya.</p>
          </div>
        )}
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-ink-3">
              <th className="py-2 font-medium">Producto</th>
              <th className="py-2 text-right font-medium">Cant.</th>
              <th className="py-2 text-right font-medium">Precio</th>
              <th className="py-2 text-right font-medium">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const p = db.products.find((x) => x.id === i.productId);
              const pres = p?.presentations.find((x) => x.id === i.presentationId);
              const price = p && pres ? (typeof i.unitPrice === "number" ? i.unitPrice : priceForClient(db, clientId, p.id, pres.id)) : 0;
              return (
                <tr key={i.key} className="border-b border-line-2">
                  <td className="py-2">
                    {p ? `${p.name} ${p.size}` : <span className="text-bad">Sin identificar: “{i.raw}”</span>}
                    {pres && <span className="block text-[12px] text-ink-3">{pres.name}</span>}
                  </td>
                  <td className="tabular py-2 text-right">{i.quantity}</td>
                  <td className="tabular py-2 text-right">{fmtMoney(price)}</td>
                  <td className="tabular py-2 text-right font-medium">{fmtMoney(price * (i.quantity || 0))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-3 space-y-1 text-right text-sm">
          {discount > 0 && (
            <p className="text-ink-3">
              Descuento {discount}%: −{fmtMoney(totals.discount)}
            </p>
          )}
          <p className="text-base font-semibold">Total {fmtMoney(totals.total)}</p>
          {attachments.length > 0 && <p className="text-[12px] text-ink-3">{attachments.length} archivo(s) adjunto(s)</p>}
        </div>
      </Modal>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <LoadOrder />
    </Suspense>
  );
}
