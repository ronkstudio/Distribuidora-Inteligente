/**
 * Operaciones del día a día de la distribuidora:
 * cambios de estado en lote, hoja de preparación (picking), hoja de reparto
 * y sugerencia de reposición. Lógica pura, sin React.
 */
import { STATUS_LABEL } from "../domain/constants.ts";
import type { Database, ID, Order, OrderStatus, Product } from "../domain/types.ts";
import { fmtMoney, orderCode, round2 } from "../utils/format.ts";
import { clientAccount } from "./accounts.ts";
import { available, baseUnitsByProduct } from "./inventory.ts";
import { canTransition, changeStatus, type StatusOptions } from "./orders.ts";
import { orderTotals } from "./pricing.ts";

/* ---------- Resumen para el cliente ---------- */

/**
 * Texto del pedido para confirmarlo al cliente por WhatsApp o email.
 * Se copia y se envía a mano: la app no manda mensajes.
 */
export function orderSummaryText(db: Database, order: Order, opts: { statusLabel: string; deliveryLabel?: string }) {
  const c = db.clients.find((x) => x.id === order.clientId);
  const t = orderTotals(order);
  const lines = [
    `*Pedido ${orderCode(order.number)}* · ${c?.name ?? ""}`,
    `Estado: ${opts.statusLabel}`,
    "",
    ...order.items.map((i) => `• ${i.quantity} × ${i.productName} (${i.presentationName}): ${fmtMoney(round2(i.quantity * i.unitPrice))}`),
    "",
    ...(t.discount > 0 ? [`Subtotal: ${fmtMoney(t.subtotal)}`, `Descuento ${order.discountPct} %: -${fmtMoney(t.discount)}`] : []),
    `*Total: ${fmtMoney(t.total)}*`,
  ];
  if (opts.deliveryLabel) lines.push(`Entrega: ${opts.deliveryLabel}${order.deliveryAddress ? `, en ${order.deliveryAddress}` : ""}`);
  lines.push("", `${db.settings.businessName} · ${db.settings.phone}`);
  return lines.join("\n");
}

/* ---------- Cambio de estado en lote ---------- */

export interface BulkResult {
  applied: ID[];
  skipped: { id: ID; code: string; reason: string }[];
}

/** Separa los pedidos seleccionados en los que pueden pasar a `to` y los que no. */
export function bulkPreview(db: Database, ids: ID[], to: OrderStatus) {
  const orders = ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o);
  const ok = orders.filter((o) => o.status !== to && canTransition(o.status, to));
  const skip = orders.filter((o) => !ok.includes(o));
  return { ok, skip };
}

/**
 * Aplica `changeStatus` pedido por pedido (con todos sus efectos de stock).
 * Los que no admiten la transición se informan y no frenan al resto.
 */
export function bulkChangeStatus(db: Database, ids: ID[], to: OrderStatus, opts: StatusOptions = {}): BulkResult {
  const result: BulkResult = { applied: [], skipped: [] };
  for (const id of ids) {
    const o = db.orders.find((x) => x.id === id);
    if (!o) continue;
    const code = orderCode(o.number);
    if (o.status === to) {
      result.skipped.push({ id, code, reason: `ya está en "${STATUS_LABEL[to]}"` });
      continue;
    }
    if (!canTransition(o.status, to)) {
      result.skipped.push({ id, code, reason: `no se puede pasar de "${STATUS_LABEL[o.status]}" a "${STATUS_LABEL[to]}"` });
      continue;
    }
    try {
      changeStatus(db, id, to, opts);
      result.applied.push(id);
    } catch (e) {
      result.skipped.push({ id, code, reason: e instanceof Error ? e.message : "error" });
    }
  }
  return result;
}

/**
 * Faltantes de stock si los pedidos `orders` pasan juntos a `to`.
 * Reservar (confirmado/preparación/listo) compara contra el disponible; entregar, contra el
 * disponible más lo que esos mismos pedidos ya tenían reservado. Sin redondear a cero.
 */
export function bulkShortages(db: Database, orders: Order[], to: OrderStatus) {
  const affected =
    to === "entregado"
      ? orders.filter((o) => o.stockState !== "deducted")
      : PREPARABLE.includes(to)
        ? orders.filter((o) => o.stockState === "none")
        : [];
  const own = baseUnitsByProduct(affected.filter((o) => o.stockState === "reserved").flatMap((o) => o.items));
  const out: { productId: ID; name: string; required: number; available: number; unit: string }[] = [];
  for (const [pid, required] of baseUnitsByProduct(affected.flatMap((o) => o.items))) {
    const p = db.products.find((x) => x.id === pid);
    if (!p) continue;
    const avail = available(p) + (own.get(pid) ?? 0);
    if (required > avail) out.push({ productId: pid, name: p.name, required, available: avail, unit: p.baseUnit });
  }
  return out;
}

/** Estados que tiene sentido ofrecer para un conjunto de pedidos (al menos uno puede pasar). */
export function bulkTargets(db: Database, ids: ID[]): OrderStatus[] {
  const order: OrderStatus[] = ["confirmado", "en_preparacion", "listo", "entregado", "pendiente_revision", "cancelado"];
  return order.filter((to) => bulkPreview(db, ids, to).ok.length > 0);
}

/* ---------- Hoja de preparación (picking) ---------- */

export interface PickingRow {
  productId: ID;
  sku: string;
  name: string;
  categoryId: string;
  baseUnit: string;
  /** Cantidad por presentación, p. ej. [{ name: "Caja x12", qty: 3 }, { name: "Unidad", qty: 4 }]. */
  byPresentation: { name: string; factor: number; qty: number }[];
  totalUnits: number;
  /** Stock físico actual (para avisar si no alcanza en depósito). */
  stock: number;
  orders: string[];
}

/** Estados revisados y aún no entregados: los únicos que se preparan y se reparten. */
export const PREPARABLE: OrderStatus[] = ["confirmado", "en_preparacion", "listo"];
export const isPreparable = (o: Order) => PREPARABLE.includes(o.status);

/** Pedidos elegidos que quedan fuera de preparación/reparto (sin revisar, entregados o cancelados). */
export function excludedOrders(db: Database, ids: ID[]) {
  return ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o && !isPreparable(o));
}

/**
 * Consolida los productos de varios pedidos para armarlos juntos en el depósito.
 * Usa las cantidades guardadas en cada pedido (no el catálogo actual).
 */
export function pickingList(db: Database, ids: ID[]): { orders: Order[]; rows: PickingRow[] } {
  const orders = ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o && isPreparable(o));
  const map = new Map<ID, PickingRow>();
  for (const o of orders) {
    for (const it of o.items) {
      const p = db.products.find((x) => x.id === it.productId);
      let row = map.get(it.productId);
      if (!row) {
        row = {
          productId: it.productId,
          sku: it.sku,
          name: it.productName,
          categoryId: p?.categoryId ?? "",
          baseUnit: p?.baseUnit ?? "unidad",
          byPresentation: [],
          totalUnits: 0,
          stock: p?.stock ?? 0,
          orders: [],
        };
        map.set(it.productId, row);
      }
      const pres = row.byPresentation.find((x) => x.name === it.presentationName && x.factor === it.factor);
      if (pres) pres.qty += it.quantity;
      else row.byPresentation.push({ name: it.presentationName, factor: it.factor, qty: it.quantity });
      row.totalUnits += it.quantity * it.factor;
      const code = orderCode(o.number);
      if (!row.orders.includes(code)) row.orders.push(code);
    }
  }
  const catOrder = new Map(db.categories.map((c, i) => [c.id, i]));
  const rows = [...map.values()].sort((a, b) => (catOrder.get(a.categoryId) ?? 99) - (catOrder.get(b.categoryId) ?? 99) || a.name.localeCompare(b.name));
  rows.forEach((r) => r.byPresentation.sort((a, b) => b.factor - a.factor));
  return { orders, rows };
}

/* ---------- Hoja de reparto ---------- */

export interface RouteStop {
  order: Order;
  clientName: string;
  phone: string;
  address: string;
  city: string;
  packages: number;
  total: number;
  /** Saldo deudor anterior de la cuenta corriente (para que el chofer lo cobre). */
  previousBalance: number;
}

/** Paradas agrupadas por localidad, para el chofer. */
export function deliveryRoute(db: Database, ids: ID[]) {
  const stops: RouteStop[] = ids
    .map((id) => db.orders.find((o) => o.id === id))
    .filter((o): o is Order => !!o && isPreparable(o))
    .map((o) => {
      const c = db.clients.find((x) => x.id === o.clientId);
      return {
        order: o,
        clientName: c?.name ?? "—",
        phone: c?.phone ?? "",
        address: o.deliveryAddress || c?.address || "",
        city: c?.city ?? "",
        packages: o.items.reduce((s, i) => s + i.quantity, 0),
        total: orderTotals(o).total,
        previousBalance: Math.max(0, clientAccount(db, o.clientId).balance),
      };
    });
  const groups = new Map<string, RouteStop[]>();
  for (const s of stops) groups.set(s.city || "Sin localidad", [...(groups.get(s.city || "Sin localidad") ?? []), s]);
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([city, list]) => ({ city, stops: list.sort((a, b) => a.address.localeCompare(b.address)), total: list.reduce((s, x) => s + x.total, 0) }));
}

/* ---------- Sugerencia de reposición ---------- */

export interface RestockRow {
  product: Product;
  available: number;
  /** Unidades de pedidos abiertos que todavía no reservaron stock. */
  pending: number;
  /** Disponible descontando lo pendiente. */
  projected: number;
  /** Unidades vendidas en el período (pedidos confirmados, en curso o entregados). */
  demand: number;
  target: number;
  suggestedUnits: number;
  /** Sugerencia redondeada a la presentación más grande (bultos de compra). */
  purchase: { name: string; factor: number; qty: number };
}

/**
 * Productos que quedan en el mínimo o por debajo, contando lo ya comprometido.
 * Objetivo = el mayor entre 2 × stock mínimo y la demanda de los últimos `days` días.
 * Sugerido = objetivo − proyectado, redondeado hacia arriba al bulto más grande.
 */
export function restockSuggestions(db: Database, days = 30, now = Date.now()): RestockRow[] {
  const since = now - days * 86400000;
  const demand = new Map<ID, number>();
  const pending = new Map<ID, number>();
  for (const o of db.orders) {
    if (o.status === "cancelado") continue;
    // Demanda = ventas revisadas (confirmadas en adelante); lo no revisado no cuenta como venta.
    if ((isPreparable(o) || o.status === "entregado") && new Date(o.createdAt).getTime() >= since) for (const [pid, u] of baseUnitsByProduct(o.items)) demand.set(pid, (demand.get(pid) ?? 0) + u);
    if (o.status !== "entregado" && o.stockState === "none") for (const [pid, u] of baseUnitsByProduct(o.items)) pending.set(pid, (pending.get(pid) ?? 0) + u);
  }
  const out: RestockRow[] = [];
  for (const p of db.products) {
    if (!p.active) continue;
    const avail = available(p);
    const pend = pending.get(p.id) ?? 0;
    const projected = avail - pend;
    if (projected > p.minStock) continue;
    const dem = demand.get(p.id) ?? 0;
    const target = Math.max(p.minStock * 2, dem);
    const need = Math.max(0, target - projected);
    if (need <= 0) continue;
    const big = [...p.presentations].sort((a, b) => b.factor - a.factor)[0];
    const qty = Math.ceil(need / big.factor);
    out.push({ product: p, available: avail, pending: pend, projected, demand: dem, target, suggestedUnits: qty * big.factor, purchase: { name: big.name, factor: big.factor, qty } });
  }
  return out.sort((a, b) => a.projected - a.product.minStock - (b.projected - b.product.minStock) || a.product.name.localeCompare(b.product.name));
}
