import { MOVEMENT_LABEL } from "../domain/constants.ts";
import type { Database, ID, MovementType, Order, OrderItem, Product } from "../domain/types.ts";
import { orderCode, unitPlural } from "../utils/format.ts";
import { nowISO, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";

export const available = (p: Product) => p.stock - p.reserved;

export type StockLevel = "ok" | "bajo" | "agotado";
export function stockLevel(p: Product): StockLevel {
  const a = available(p);
  if (a <= 0) return "agotado";
  if (a <= p.minStock) return "bajo";
  return "ok";
}

/** Unidades base requeridas por producto en un conjunto de ítems. */
export function baseUnitsByProduct(items: Pick<OrderItem, "productId" | "quantity" | "factor">[]) {
  const map = new Map<ID, number>();
  for (const i of items) map.set(i.productId, (map.get(i.productId) ?? 0) + i.quantity * i.factor);
  return map;
}

interface MoveOpts {
  orderId?: ID;
  note?: string;
  at?: string;
  /** Para "entrega": si el pedido tenía stock reservado. */
  fromReservation?: boolean;
  silentAudit?: boolean;
}

/**
 * Aplica un movimiento de inventario. `quantity` siempre en unidades base.
 * - ingreso: +stock · egreso: −stock · ajuste: ±stock
 * - reserva: +reservado · liberacion: −reservado
 * - entrega: −stock (y −reservado si venía de reserva)
 */
export function applyMovement(db: Database, productId: ID, type: MovementType, quantity: number, opts: MoveOpts = {}) {
  const p = db.products.find((x) => x.id === productId);
  if (!p) throw new Error("Producto inexistente");
  if (!Number.isFinite(quantity)) throw new Error("Cantidad inválida");
  const q = Math.abs(quantity);
  let signed = quantity;
  switch (type) {
    case "ingreso":
      p.stock += q;
      signed = q;
      break;
    case "egreso":
      p.stock -= q;
      signed = -q;
      break;
    case "ajuste":
      p.stock += quantity;
      break;
    case "reserva":
      p.reserved += q;
      signed = q;
      break;
    case "liberacion":
      p.reserved = Math.max(0, p.reserved - q);
      signed = -q;
      break;
    case "entrega":
      p.stock -= q;
      if (opts.fromReservation) p.reserved = Math.max(0, p.reserved - q);
      signed = -q;
      break;
  }
  const at = opts.at ?? nowISO();
  p.updatedAt = at;
  db.movements.unshift({
    id: uid("mov"),
    at,
    productId,
    type,
    quantity: signed,
    stockAfter: p.stock,
    reservedAfter: p.reserved,
    orderId: opts.orderId,
    note: opts.note,
  });
  if (!opts.silentAudit) {
    logAudit(db, "inventario", type, `${MOVEMENT_LABEL[type]}: ${p.name} ${signed > 0 ? "+" : ""}${signed} ${unitPlural(Math.abs(signed), p.baseUnit)}${opts.note ? ` · ${opts.note}` : ""}`, productId, at);
  }
}

/** Reserva el stock de un pedido. Idempotente: no reserva dos veces. */
export function reserveOrderStock(db: Database, order: Order, at?: string): boolean {
  if (order.stockState !== "none") return false;
  for (const [pid, units] of baseUnitsByProduct(order.items)) {
    applyMovement(db, pid, "reserva", units, { orderId: order.id, note: orderCode(order.number), at, silentAudit: true });
  }
  order.stockState = "reserved";
  logAudit(db, "inventario", "reserva", `Stock reservado para el pedido ${orderCode(order.number)}`, order.id, at);
  return true;
}

/** Libera la reserva de un pedido (si la tiene). */
export function releaseOrderStock(db: Database, order: Order, at?: string): boolean {
  if (order.stockState !== "reserved") return false;
  for (const [pid, units] of baseUnitsByProduct(order.items)) {
    applyMovement(db, pid, "liberacion", units, { orderId: order.id, note: orderCode(order.number), at, silentAudit: true });
  }
  order.stockState = "none";
  logAudit(db, "inventario", "liberacion", `Reserva liberada del pedido ${orderCode(order.number)}`, order.id, at);
  return true;
}

/** Descuenta definitivamente el stock de un pedido entregado. Nunca descuenta dos veces. */
export function deductOrderStock(db: Database, order: Order, at?: string): boolean {
  if (order.stockState === "deducted") return false;
  const fromReservation = order.stockState === "reserved";
  for (const [pid, units] of baseUnitsByProduct(order.items)) {
    applyMovement(db, pid, "entrega", units, { orderId: order.id, note: orderCode(order.number), fromReservation, at, silentAudit: true });
  }
  order.stockState = "deducted";
  logAudit(db, "inventario", "entrega", `Stock descontado por entrega del pedido ${orderCode(order.number)}`, order.id, at);
  return true;
}

/** Faltantes de stock para un conjunto de ítems (considera la reserva propia del pedido). */
export function stockShortages(db: Database, items: Pick<OrderItem, "productId" | "quantity" | "factor">[], ownReservation?: Order) {
  const own = ownReservation && ownReservation.stockState === "reserved" ? baseUnitsByProduct(ownReservation.items) : new Map<ID, number>();
  const out: { productId: ID; name: string; required: number; available: number; unit: string }[] = [];
  for (const [pid, required] of baseUnitsByProduct(items)) {
    const p = db.products.find((x) => x.id === pid);
    if (!p) continue;
    const avail = available(p) + (own.get(pid) ?? 0);
    if (required > avail) out.push({ productId: pid, name: p.name, required, available: Math.max(0, avail), unit: p.baseUnit });
  }
  return out;
}
