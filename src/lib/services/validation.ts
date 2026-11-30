/**
 * Detección de posibles errores en pedidos mediante REGLAS PROGRAMADAS.
 * No hay inteligencia artificial: cada advertencia tiene una regla explícita.
 * Las advertencias no bloquean: el administrador revisa y decide.
 */
import type { Database, ID, Order } from "../domain/types.ts";
import { fmtMoney, unitPlural } from "../utils/format.ts";
import { available } from "./inventory.ts";
import { clientAccount } from "./accounts.ts";
import { orderTotals, priceForClient } from "./pricing.ts";

export type WarningCode =
  | "cantidad_cero"
  | "sin_identificar"
  | "producto_inactivo"
  | "agotado"
  | "stock_insuficiente"
  | "cantidad_inusual"
  | "duplicado"
  | "presentacion_incorrecta"
  | "precio_distinto"
  | "limite_credito";

export interface ItemWarning {
  code: WarningCode;
  level: "error" | "warning";
  message: string;
  /** Índice del ítem dentro de la lista evaluada (-1 = advertencia del pedido completo). */
  index: number;
}

export interface CheckItem {
  productId: ID | null;
  presentationId: ID | null;
  quantity: number;
  unitPrice?: number;
}

/** Promedio de unidades base que el cliente compra de un producto por pedido. */
export function usualQuantity(db: Database, clientId: ID, productId: ID, excludeOrderId?: ID) {
  let total = 0;
  let count = 0;
  for (const o of db.orders) {
    if (o.clientId !== clientId || o.id === excludeOrderId || o.status === "cancelado") continue;
    const units = o.items.filter((i) => i.productId === productId).reduce((s, i) => s + i.quantity * i.factor, 0);
    if (units > 0) {
      total += units;
      count++;
    }
  }
  return count > 0 ? { avg: total / count, count } : null;
}

export function checkItems(db: Database, clientId: ID | null, items: CheckItem[], opts: { order?: Order } = {}): ItemWarning[] {
  const out: ItemWarning[] = [];
  const factor = db.settings.orders.unusualQtyFactor || 3;
  const ownRes = new Map<ID, number>();
  if (opts.order?.stockState === "reserved") {
    for (const i of opts.order.items) ownRes.set(i.productId, (ownRes.get(i.productId) ?? 0) + i.quantity * i.factor);
  }
  // Demanda total por producto dentro del mismo pedido (para stock insuficiente).
  const demand = new Map<ID, number>();
  items.forEach((it) => {
    const p = db.products.find((x) => x.id === it.productId);
    const pres = p?.presentations.find((x) => x.id === it.presentationId);
    if (p && pres && it.quantity > 0) demand.set(p.id, (demand.get(p.id) ?? 0) + it.quantity * pres.factor);
  });
  const seen = new Map<string, number>();

  items.forEach((it, index) => {
    if (!it.productId) {
      out.push({ code: "sin_identificar", level: "error", index, message: "Producto pendiente de identificación" });
      return;
    }
    const p = db.products.find((x) => x.id === it.productId);
    if (!p) {
      out.push({ code: "sin_identificar", level: "error", index, message: "El producto ya no existe en el catálogo" });
      return;
    }
    const pres = p.presentations.find((x) => x.id === it.presentationId);
    if (!pres) out.push({ code: "presentacion_incorrecta", level: "error", index, message: "Presentación inexistente para este producto" });
    if (!(it.quantity > 0)) out.push({ code: "cantidad_cero", level: "error", index, message: "Cantidad igual a cero o inválida" });
    if (!Number.isInteger(it.quantity) && it.quantity > 0) {
      out.push({ code: "presentacion_incorrecta", level: "warning", index, message: `Cantidad fraccionada (${it.quantity}) para "${pres?.name ?? "presentación"}"` });
    }
    if (!p.active) out.push({ code: "producto_inactivo", level: "warning", index, message: "Producto inactivo en el catálogo" });

    const avail = available(p) + (ownRes.get(p.id) ?? 0);
    const need = demand.get(p.id) ?? 0;
    if (avail <= 0) out.push({ code: "agotado", level: "warning", index, message: "Producto agotado" });
    else if (need > avail) {
      out.push({ code: "stock_insuficiente", level: "warning", index, message: `Stock insuficiente: pide ${need} ${unitPlural(need, p.baseUnit)}, disponible ${avail}` });
    }

    const key = `${p.id}|${it.presentationId}`;
    if (seen.has(key)) out.push({ code: "duplicado", level: "warning", index, message: `Producto repetido (también en la línea ${seen.get(key)! + 1})` });
    else seen.set(key, index);

    if (clientId && pres && it.quantity > 0) {
      const usual = usualQuantity(db, clientId, p.id, opts.order?.id);
      const units = it.quantity * pres.factor;
      if (usual && units > usual.avg * factor && units - usual.avg >= 6) {
        out.push({
          code: "cantidad_inusual",
          level: "warning",
          index,
          message: `Cantidad inusual: ${units} ${unitPlural(units, p.baseUnit)} vs. ${Math.round(usual.avg)} habituales`,
        });
      }
      if (typeof it.unitPrice === "number") {
        const list = priceForClient(db, clientId, p.id, pres.id);
        if (Math.abs(list - it.unitPrice) > 0.009) {
          out.push({ code: "precio_distinto", level: "warning", index, message: `Precio distinto a la lista del cliente (${fmtMoney(list)})` });
        }
      }
    }
  });
  return out;
}

/**
 * Límite de crédito: saldo de la cuenta + pedidos abiertos (aún no entregados) + este pedido.
 * Es una advertencia: la distribuidora decide si lo entrega igual.
 */
export function creditWarning(db: Database, clientId: ID | null, orderTotal: number, excludeOrderId?: ID): ItemWarning | null {
  if (!clientId) return null;
  const limit = db.clients.find((c) => c.id === clientId)?.creditLimit;
  if (!limit || limit <= 0) return null;
  const { balance } = clientAccount(db, clientId);
  const open = db.orders
    .filter((o) => o.clientId === clientId && o.id !== excludeOrderId && o.status !== "entregado" && o.status !== "cancelado")
    .reduce((s, o) => s + orderTotals(o).total, 0);
  const projected = balance + open + orderTotal;
  if (projected <= limit) return null;
  return {
    code: "limite_credito",
    level: "warning",
    index: -1,
    message: `Supera el límite de crédito de ${fmtMoney(limit)}: saldo ${fmtMoney(balance)} + otros pedidos abiertos ${fmtMoney(open)} + este pedido ${fmtMoney(orderTotal)}`,
  };
}

/** Advertencias de un pedido guardado. En pedidos cerrados no se evalúa stock ni precios. */
export function orderWarnings(db: Database, order: Order): ItemWarning[] {
  if (order.status === "entregado" || order.status === "cancelado") return [];
  const ws = checkItems(
    db,
    order.clientId,
    order.items.map((i) => ({ productId: i.productId, presentationId: i.presentationId, quantity: i.quantity })),
    { order },
  );
  const credit = creditWarning(db, order.clientId, orderTotals(order).total, order.id);
  if (credit) ws.push(credit);
  // Precio: se compara con el precio de lista registrado al cargar el ítem (los precios de pedido quedan congelados).
  order.items.forEach((i, index) => {
    if (Math.abs(i.unitPrice - i.listPrice) > 0.009) {
      ws.push({ code: "precio_distinto", level: "warning", index, message: `Precio modificado manualmente (lista: ${fmtMoney(i.listPrice)})` });
    }
  });
  return ws;
}

export const WARNING_LABEL: Record<WarningCode, string> = {
  cantidad_cero: "Cantidad cero",
  sin_identificar: "Sin identificar",
  producto_inactivo: "Producto inactivo",
  agotado: "Agotado",
  stock_insuficiente: "Stock insuficiente",
  cantidad_inusual: "Cantidad inusual",
  duplicado: "Duplicado",
  presentacion_incorrecta: "Presentación",
  precio_distinto: "Precio distinto",
  limite_credito: "Límite de crédito",
};
