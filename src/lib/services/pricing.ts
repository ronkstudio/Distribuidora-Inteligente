import type { Database, Order, OrderItem, Presentation, PriceList, Product, ID } from "../domain/types.ts";
import { round2 } from "../utils/format.ts";
import { nowISO, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";

/** Precio por unidad base de un producto según una lista. */
export function listUnitPrice(db: Database, product: Product, priceListId: ID | null | undefined): number {
  const list = priceListId ? db.priceLists.find((l) => l.id === priceListId) : undefined;
  if (!list) return product.price;
  const own = list.prices[product.id];
  if (typeof own === "number") return own;
  return round2(product.price * (1 + list.adjustmentPct / 100));
}

/** Precio de una presentación a partir del precio por unidad base. */
export function presentationPrice(unitPrice: number, pres: Presentation): number {
  return round2(unitPrice * pres.factor * (1 - (pres.discountPct || 0) / 100));
}

export function priceForClient(db: Database, clientId: ID | null | undefined, productId: ID, presentationId: ID): number {
  const product = db.products.find((p) => p.id === productId);
  if (!product) return 0;
  const pres = product.presentations.find((p) => p.id === presentationId) ?? product.presentations[0];
  const client = clientId ? db.clients.find((c) => c.id === clientId) : undefined;
  return presentationPrice(listUnitPrice(db, product, client?.priceListId), pres);
}

export function itemSubtotal(i: Pick<OrderItem, "quantity" | "unitPrice">) {
  return round2(i.quantity * i.unitPrice);
}

export function orderTotals(order: Pick<Order, "items" | "discountPct">) {
  const subtotal = round2(order.items.reduce((s, i) => s + itemSubtotal(i), 0));
  const discount = round2((subtotal * (order.discountPct || 0)) / 100);
  return { subtotal, discount, total: round2(subtotal - discount), units: order.items.reduce((s, i) => s + i.quantity, 0) };
}

/** Cambia el precio de un producto en una lista (null = quitar precio propio). Los pedidos guardados no cambian. */
export function setListPrice(db: Database, listId: ID, productId: ID, price: number | null, note?: string) {
  const list = db.priceLists.find((l) => l.id === listId);
  const product = db.products.find((p) => p.id === productId);
  if (!list || !product) throw new Error("Lista o producto inexistente");
  if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error("Precio inválido");
  const old = typeof list.prices[productId] === "number" ? list.prices[productId] : null;
  if (old === price) return;
  if (price === null) delete list.prices[productId];
  else list.prices[productId] = round2(price);
  db.priceChanges.unshift({ id: uid("pc"), at: nowISO(), productId, priceListId: listId, oldPrice: old, newPrice: price, note });
  logAudit(
    db,
    "precio",
    "modificacion",
    `${product.name}: precio en "${list.name}" ${old === null ? "(ajuste general)" : `$${old}`} → ${price === null ? "(ajuste general)" : `$${price}`}`,
    productId,
  );
}

export function setBasePrice(db: Database, productId: ID, price: number, note?: string) {
  const product = db.products.find((p) => p.id === productId);
  if (!product) throw new Error("Producto inexistente");
  if (!Number.isFinite(price) || price < 0) throw new Error("Precio inválido");
  if (product.price === price) return;
  db.priceChanges.unshift({ id: uid("pc"), at: nowISO(), productId, priceListId: null, oldPrice: product.price, newPrice: price, note });
  logAudit(db, "precio", "modificacion", `${product.name}: precio base $${product.price} → $${price}`, productId);
  product.price = round2(price);
  product.updatedAt = nowISO();
}

/* ---------------- Actualización masiva (inflación) ---------------- */

export interface BulkPriceInput {
  /** Productos alcanzados (vacío = ninguno). */
  productIds: ID[];
  /** Porcentaje a aplicar: 8 = +8 %, -5 = −5 %. */
  pct: number;
  /** Redondeo del precio por unidad base: 0 = sin redondeo, 10/50/100 = al múltiplo más cercano. */
  roundTo: 0 | 1 | 10 | 50 | 100;
  /** Aplicar también a los precios propios fijados en listas (si no, quedan desactualizados). */
  includeListPrices: boolean;
  /** Actualizar también el costo (cuando el aumento viene del proveedor). Solo en modo porcentaje. */
  includeCost: boolean;
  /**
   * porcentaje: precio actual × (1 + pct).
   * recargo: precio = costo × (1 + pct) (los productos sin costo cargado se omiten).
   */
  mode?: "porcentaje" | "recargo";
}

export function roundPrice(v: number, to: BulkPriceInput["roundTo"]) {
  if (!to) return round2(v);
  return Math.max(to, Math.round(v / to) * to);
}

/** Vista previa: precio actual y nuevo de cada producto. No modifica nada. */
export function previewBulkPrices(db: Database, input: BulkPriceInput) {
  const f = 1 + input.pct / 100;
  const markup = input.mode === "recargo";
  return input.productIds
    .map((id) => db.products.find((p) => p.id === id))
    .filter((p): p is Product => !!p && (!markup || p.cost > 0))
    .map((p) => {
      const own = db.priceLists.filter((l) => typeof l.prices[p.id] === "number").length;
      const newPrice = roundPrice((markup ? p.cost : p.price) * f, input.roundTo);
      const newCost = !markup && input.includeCost ? round2(p.cost * f) : p.cost;
      return { product: p, oldPrice: p.price, newPrice, oldCost: p.cost, newCost, listPrices: own, margin: newPrice > 0 ? (newPrice - newCost) / newPrice : 0 };
    });
}

/**
 * Aplica un ajuste porcentual a muchos productos a la vez. Queda registrado en el
 * historial de precios de cada producto. Los pedidos ya cargados no cambian
 * (tienen su precio congelado); los nuevos usan el precio actualizado.
 */
export function applyBulkPrices(db: Database, input: BulkPriceInput) {
  const markup = input.mode === "recargo";
  if (!Number.isFinite(input.pct) || input.pct === 0) throw new Error("Ingresá un porcentaje distinto de cero");
  if (markup && input.pct < 0) throw new Error("El recargo sobre el costo debe ser positivo");
  if (input.pct <= -90 || input.pct > 300) throw new Error("El porcentaje debe estar entre -90 % y +300 %");
  const rows = previewBulkPrices(db, input);
  if (!rows.length) throw new Error("No hay productos seleccionados");
  const at = nowISO();
  const note = markup ? `Precio = costo + ${input.pct} %` : `Actualización masiva ${input.pct > 0 ? "+" : ""}${input.pct} %`;
  let listChanges = 0;
  for (const r of rows) {
    const p = r.product;
    if (r.newPrice !== p.price) {
      db.priceChanges.unshift({ id: uid("pc"), at, productId: p.id, priceListId: null, oldPrice: p.price, newPrice: r.newPrice, note });
      p.price = r.newPrice;
    }
    const ratio = r.oldPrice > 0 ? r.newPrice / r.oldPrice : 1;
    if (input.includeCost && !markup) p.cost = r.newCost;
    if (input.includeListPrices) {
      for (const l of db.priceLists) {
        const old = l.prices[p.id];
        if (typeof old !== "number") continue;
        // Los precios propios de listas se mueven en la misma proporción que el precio base.
        const nw = roundPrice(old * ratio, input.roundTo);
        if (nw === old) continue;
        l.prices[p.id] = nw;
        db.priceChanges.unshift({ id: uid("pc"), at, productId: p.id, priceListId: l.id, oldPrice: old, newPrice: nw, note });
        listChanges++;
      }
    }
    p.updatedAt = at;
  }
  logAudit(db, "precio", "modificacion", `${note} sobre ${rows.length} productos${listChanges ? ` y ${listChanges} precios de listas` : ""}${input.includeCost && !markup ? " (incluye costo)" : ""}`, undefined, at);
  return { products: rows.length, listChanges };
}

/* ---------------- Listas de precios ---------------- */
export type PriceListInput = Pick<PriceList, "name" | "kind" | "description" | "adjustmentPct">;

function validateList(db: Database, v: PriceListInput, id?: ID) {
  if (!v.name.trim()) throw new Error("Ingresá un nombre para la lista");
  if (db.priceLists.some((l) => l.id !== id && l.name.trim().toLowerCase() === v.name.trim().toLowerCase())) throw new Error("Ya existe una lista con ese nombre");
  if (!Number.isFinite(v.adjustmentPct) || v.adjustmentPct < -90 || v.adjustmentPct > 200) throw new Error("El ajuste debe estar entre -90% y +200%");
}

export function createPriceList(db: Database, v: PriceListInput, copyFrom?: ID): PriceList {
  validateList(db, v);
  const src = copyFrom ? db.priceLists.find((l) => l.id === copyFrom) : undefined;
  const list: PriceList = { id: uid("pl"), ...v, name: v.name.trim(), prices: src ? { ...src.prices } : {}, createdAt: nowISO() };
  db.priceLists.push(list);
  logAudit(db, "precio", "alta", `Lista de precios creada: ${list.name}${src ? ` (copia de ${src.name})` : ""}`, list.id);
  return list;
}

export function updatePriceList(db: Database, id: ID, v: PriceListInput) {
  const l = db.priceLists.find((x) => x.id === id);
  if (!l) throw new Error("Lista inexistente");
  validateList(db, v, id);
  const parts: string[] = [];
  if (l.name !== v.name.trim()) parts.push(`nombre "${v.name.trim()}"`);
  if (l.adjustmentPct !== v.adjustmentPct) parts.push(`ajuste ${l.adjustmentPct}% → ${v.adjustmentPct}%`);
  if (l.kind !== v.kind) parts.push(`tipo ${v.kind}`);
  Object.assign(l, v, { name: v.name.trim() });
  if (parts.length) logAudit(db, "precio", "modificacion", `Lista ${l.name}: ${parts.join(", ")}`, id);
}

export function deletePriceList(db: Database, id: ID) {
  const l = db.priceLists.find((x) => x.id === id);
  if (!l) throw new Error("Lista inexistente");
  const n = db.clients.filter((c) => c.priceListId === id).length;
  if (n) throw new Error(`La lista está asignada a ${n} cliente(s): reasignalos antes de eliminarla`);
  if (db.priceLists.length === 1) throw new Error("Debe existir al menos una lista");
  db.priceLists = db.priceLists.filter((x) => x.id !== id);
  logAudit(db, "precio", "baja", `Lista de precios eliminada: ${l.name}`, id);
}
