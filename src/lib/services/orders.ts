import { LOCKED_STATUSES, STATUS_LABEL, STATUS_TRANSITIONS } from "../domain/constants.ts";
import type { Attachment, Database, ID, Order, OrderChannel, OrderItem, OrderStatus } from "../domain/types.ts";
import { orderCode, round2 } from "../utils/format.ts";
import { nowISO, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";
import { deductOrderStock, releaseOrderStock, reserveOrderStock } from "./inventory.ts";
import { nextDelivery } from "./delivery.ts";
import { priceForClient } from "./pricing.ts";

/** Ítem en borrador (pantalla de revisión). `unitPrice` undefined = precio de lista. */
export interface DraftItem {
  key: string;
  productId: ID | null;
  presentationId: ID | null;
  quantity: number;
  unitPrice?: number;
  /** Texto original (intérprete de texto). */
  raw?: string;
  matchStatus?: "identificado" | "revisar" | "pendiente";
  candidates?: ID[];
  note?: string;
  /** Pista de presentación detectada en el texto (caja/pack vs. unidad). */
  presentationHint?: "box" | "unit";
}

export interface NewOrderInput {
  clientId: ID;
  channel: OrderChannel;
  items: DraftItem[];
  notes?: string;
  discountPct?: number;
  status?: OrderStatus;
  sourceText?: string;
  attachments?: Attachment[];
  deliveryDate?: string;
  deliveryAddress?: string;
  actor?: string;
  at?: string;
}

/** Estados en los que un pedido puede mantener stock reservado. */
const RESERVABLE: OrderStatus[] = ["confirmado", "en_preparacion", "listo"];

export function buildItem(db: Database, clientId: ID, d: DraftItem): OrderItem {
  const p = db.products.find((x) => x.id === d.productId);
  if (!p) throw new Error("Hay productos sin identificar");
  const pres = p.presentations.find((x) => x.id === d.presentationId) ?? p.presentations[0];
  const listPrice = priceForClient(db, clientId, p.id, pres.id);
  return {
    id: uid("it"),
    productId: p.id,
    presentationId: pres.id,
    quantity: d.quantity,
    unitPrice: typeof d.unitPrice === "number" ? d.unitPrice : listPrice,
    listPrice,
    unitCost: round2(p.cost * pres.factor),
    productName: `${p.name}${p.size ? ` ${p.size}` : ""}`,
    presentationName: pres.name,
    factor: pres.factor,
    sku: p.sku,
  };
}

function event(order: Order, type: Order["history"][number]["type"], description: string, actor: string, at = nowISO()) {
  order.history.unshift({ id: uid("ev"), at, type, description, actor });
}

export function createOrder(db: Database, input: NewOrderInput): Order {
  const client = db.clients.find((c) => c.id === input.clientId);
  if (!client) throw new Error("Seleccioná un cliente");
  const valid = input.items.filter((i) => i.productId);
  if (valid.length === 0) throw new Error("El pedido no tiene productos");
  if (input.items.some((i) => !i.productId)) throw new Error("Hay productos pendientes de identificación");
  if (valid.some((i) => !(i.quantity > 0))) throw new Error("Hay cantidades en cero o inválidas");
  const at = input.at ?? nowISO();
  const number = db.settings.orders.nextOrderNumber++;
  const actor = input.actor ?? "Administrador";
  const order: Order = {
    id: uid("ord"),
    number,
    clientId: client.id,
    createdAt: at,
    updatedAt: at,
    channel: input.channel,
    status: input.status ?? "pendiente_revision",
    items: valid.map((d) => buildItem(db, client.id, d)),
    discountPct: input.discountPct ?? 0,
    notes: input.notes?.trim() ?? "",
    sourceText: input.sourceText,
    attachments: input.attachments ?? [],
    deliveryDate: input.deliveryDate || nextDelivery(db, client.id, new Date(at))?.date,
    deliveryAddress: input.deliveryAddress ?? client.address,
    stockState: "none",
    priceListId: client.priceListId,
    history: [],
  };
  event(order, "creado", `Pedido creado (${STATUS_LABEL[order.status]})`, actor, at);
  db.orders.unshift(order);
  logAudit(db, "pedido", "alta", `Pedido ${orderCode(number)} creado para ${client.name} (${actor})`, order.id, at);
  return order;
}

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return STATUS_TRANSITIONS[from].includes(to);
}

export interface StatusOptions {
  actor?: string;
  /** Forzar reserva (true) o evitarla (false). Por defecto usa la configuración. */
  reserve?: boolean;
  at?: string;
  note?: string;
}

/**
 * Cambia el estado de un pedido aplicando los efectos sobre el stock:
 * - En preparación / Listo: reserva (si está configurado y no estaba reservado).
 * - Entregado: descuenta definitivamente (una sola vez).
 * - Cancelado o retroceso a un estado sin reserva: libera la reserva.
 */
export function changeStatus(db: Database, orderId: ID, to: OrderStatus, opts: StatusOptions = {}) {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  const from = order.status;
  if (from === to) return order;
  if (!canTransition(from, to)) throw new Error(`No se puede pasar de "${STATUS_LABEL[from]}" a "${STATUS_LABEL[to]}"`);
  const at = opts.at ?? nowISO();
  const actor = opts.actor ?? "Administrador";

  if (to === "entregado") {
    order.deliveredAt = at;
    deductOrderStock(db, order, at);
    event(order, "stock", "Stock descontado definitivamente", actor, at);
  } else if (to === "cancelado" || !RESERVABLE.includes(to)) {
    if (releaseOrderStock(db, order, at)) event(order, "stock", "Reserva de stock liberada", actor, at);
  } else if ((to === "en_preparacion" || to === "listo") && order.stockState === "none") {
    const shouldReserve = opts.reserve ?? db.settings.orders.autoReserveOnPreparation;
    if (shouldReserve) {
      reserveOrderStock(db, order, at);
      event(order, "stock", "Stock reservado", actor, at);
    }
  }

  order.status = to;
  order.updatedAt = at;
  event(order, "estado", `Estado: ${STATUS_LABEL[from]} → ${STATUS_LABEL[to]}${opts.note ? ` · ${opts.note}` : ""}`, actor, at);
  const client = db.clients.find((c) => c.id === order.clientId);
  logAudit(db, "pedido", "estado", `${orderCode(order.number)} (${client?.name ?? "—"}): ${STATUS_LABEL[from]} → ${STATUS_LABEL[to]}`, order.id, at);
  return order;
}

/** Estados en los que el comercio puede cancelar desde el portal (todavía no confirmado). */
export const CLIENT_CANCELLABLE: OrderStatus[] = ["recibido", "pendiente_revision"];

/** Cancelación pedida por el comercio desde el portal: solo sus pedidos y antes de la confirmación. */
export function cancelByClient(db: Database, clientId: ID, orderId: ID, reason?: string) {
  const order = db.orders.find((o) => o.id === orderId && o.clientId === clientId);
  if (!order) throw new Error("Pedido no encontrado");
  if (!CLIENT_CANCELLABLE.includes(order.status)) throw new Error("El pedido ya fue confirmado: comunicate con la distribuidora para modificarlo");
  const client = db.clients.find((c) => c.id === clientId);
  return changeStatus(db, orderId, "cancelado", { actor: `Portal: ${client?.name ?? ""}`, note: reason?.trim() ? `Cancelado por el cliente: ${reason.trim()}` : "Cancelado por el cliente" });
}

export function reserveStockManually(db: Database, orderId: ID, actor = "Administrador") {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  if (!RESERVABLE.includes(order.status)) throw new Error("Solo se reserva stock de pedidos confirmados o en preparación");
  if (!reserveOrderStock(db, order)) throw new Error("El pedido ya tiene stock reservado");
  event(order, "stock", "Stock reservado manualmente", actor);
}

export function releaseStockManually(db: Database, orderId: ID, actor = "Administrador") {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  if (!releaseOrderStock(db, order)) throw new Error("El pedido no tiene stock reservado");
  event(order, "stock", "Reserva liberada manualmente", actor);
}

/** Reemplaza los ítems del pedido. Si tenía stock reservado, re-sincroniza la reserva. */
export function updateOrderItems(db: Database, orderId: ID, drafts: DraftItem[], actor = "Administrador") {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  if (LOCKED_STATUSES.includes(order.status)) throw new Error("El pedido ya no se puede modificar");
  if (drafts.length === 0) throw new Error("El pedido debe tener al menos un producto");
  if (drafts.some((d) => !d.productId)) throw new Error("Hay productos sin identificar");
  if (drafts.some((d) => !(d.quantity > 0))) throw new Error("Hay cantidades en cero o inválidas");
  if (!db.settings.orders.allowPriceEdit && drafts.some((d) => typeof d.unitPrice === "number" && !sameAsExisting(order, d))) {
    throw new Error("No tenés permiso para modificar precios (Configuración → Pedidos)");
  }

  const before = order.items;
  const next = drafts.map((d) => {
    const existing = before.find((b) => b.id === d.key);
    // Ítems existentes conservan su precio congelado salvo que se edite explícitamente.
    if (existing && existing.productId === d.productId && existing.presentationId === d.presentationId) {
      return { ...existing, quantity: d.quantity, unitPrice: typeof d.unitPrice === "number" ? d.unitPrice : existing.unitPrice };
    }
    return buildItem(db, order.clientId, d);
  });

  const changes = describeItemChanges(before, next);
  if (changes.length === 0) return order;

  const wasReserved = order.stockState === "reserved";
  if (wasReserved) releaseOrderStock(db, order);
  order.items = next;
  if (wasReserved) reserveOrderStock(db, order);

  order.updatedAt = nowISO();
  event(order, "edicion", changes.join(" · "), actor);
  logAudit(db, "pedido", "modificacion", `${orderCode(order.number)}: ${changes.join(" · ")}`, order.id);
  return order;
}

function sameAsExisting(order: Order, d: DraftItem) {
  const ex = order.items.find((i) => i.id === d.key);
  return !!ex && ex.unitPrice === d.unitPrice;
}

function describeItemChanges(before: OrderItem[], after: OrderItem[]) {
  const out: string[] = [];
  for (const a of after) {
    const b = before.find((x) => x.id === a.id);
    if (!b) out.push(`Agregado ${a.quantity} × ${a.productName} (${a.presentationName})`);
    else {
      if (b.quantity !== a.quantity) out.push(`${a.productName}: cantidad ${b.quantity} → ${a.quantity}`);
      if (b.unitPrice !== a.unitPrice) out.push(`${a.productName}: precio $${b.unitPrice} → $${a.unitPrice}`);
    }
  }
  for (const b of before) if (!after.find((a) => a.id === b.id)) out.push(`Eliminado ${b.productName} (${b.presentationName})`);
  return out;
}

export function updateOrderMeta(
  db: Database,
  orderId: ID,
  patch: Partial<Pick<Order, "notes" | "discountPct" | "deliveryDate" | "deliveryAddress" | "channel">>,
  actor = "Administrador",
) {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  if (patch.discountPct !== undefined && (patch.discountPct < 0 || patch.discountPct > 100)) throw new Error("Descuento inválido (0 a 100%)");
  const parts: string[] = [];
  if (patch.notes !== undefined && patch.notes !== order.notes) parts.push("Observaciones actualizadas");
  if (patch.discountPct !== undefined && patch.discountPct !== order.discountPct) parts.push(`Descuento ${order.discountPct}% → ${patch.discountPct}%`);
  if (patch.deliveryDate !== undefined && patch.deliveryDate !== order.deliveryDate) parts.push(`Entrega: ${patch.deliveryDate || "sin fecha"}`);
  if (patch.deliveryAddress !== undefined && patch.deliveryAddress !== order.deliveryAddress) parts.push("Dirección de entrega actualizada");
  if (patch.channel !== undefined && patch.channel !== order.channel) parts.push("Medio de recepción actualizado");
  if (parts.length === 0) return order;
  Object.assign(order, patch, { updatedAt: nowISO() });
  event(order, "edicion", parts.join(" · "), actor);
  logAudit(db, "pedido", "modificacion", `${orderCode(order.number)}: ${parts.join(" · ")}`, order.id);
  return order;
}

export function addOrderNote(db: Database, orderId: ID, text: string, actor = "Administrador") {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  const t = text.trim();
  if (!t) throw new Error("La nota está vacía");
  event(order, "nota", t, actor);
  order.updatedAt = nowISO();
}

export function addOrderAttachment(db: Database, orderId: ID, att: Attachment) {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  order.attachments.push(att);
  event(order, "edicion", `Archivo adjunto: ${att.name}`, "Administrador");
}

/** Elimina definitivamente un pedido (solo cancelados, sin stock comprometido). */
export function deleteOrder(db: Database, orderId: ID) {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  if (order.status !== "cancelado") throw new Error("Solo se pueden eliminar pedidos cancelados");
  if (order.stockState === "reserved") releaseOrderStock(db, order);
  db.orders = db.orders.filter((o) => o.id !== orderId);
  logAudit(db, "pedido", "baja", `Pedido ${orderCode(order.number)} eliminado`, orderId);
}

/** Borrador a partir de un pedido anterior: mismos productos y cantidades, precios vigentes. */
export function repeatOrderDraft(db: Database, orderId: ID): DraftItem[] {
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) throw new Error("Pedido inexistente");
  return order.items
    .filter((i) => db.products.some((p) => p.id === i.productId))
    .map((i) => {
      const p = db.products.find((x) => x.id === i.productId)!;
      const pres = p.presentations.find((x) => x.id === i.presentationId) ?? p.presentations[0];
      return { key: uid("d"), productId: p.id, presentationId: pres.id, quantity: i.quantity, matchStatus: "identificado" as const };
    });
}
