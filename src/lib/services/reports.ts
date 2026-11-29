/**
 * Reportes de ventas: qué se vende, a quién y con qué margen.
 * Venta = pedido revisado (confirmado, en preparación, listo o entregado) creado en el período.
 * Los recibidos o pendientes de revisión todavía no son venta: pueden cambiar o cancelarse.
 * El margen usa el costo guardado en cada ítem; si un ítem viejo no lo tiene, se usa
 * el costo actual del producto y el reporte lo indica como estimado.
 */
import type { Database, ID, Order, OrderChannel, OrderStatus } from "../domain/types.ts";
import { dayKey, round2 } from "../utils/format.ts";
import { itemSubtotal, orderTotals } from "./pricing.ts";

const SOLD: OrderStatus[] = ["confirmado", "en_preparacion", "listo", "entregado"];

export interface Period {
  from: Date;
  to: Date;
}

export function periodFromPreset(preset: "7d" | "30d" | "90d" | "mes" | "mes_anterior", now = new Date()): Period {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (preset === "mes") start.setDate(1);
  else if (preset === "mes_anterior") {
    start.setMonth(start.getMonth() - 1, 1);
    end.setTime(new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime());
  } else start.setDate(start.getDate() - ({ "7d": 6, "30d": 29, "90d": 89 } as const)[preset]);
  return { from: start, to: end };
}

interface Agg {
  amount: number;
  cost: number;
  units: number;
  orders: Set<ID>;
}
const agg = (): Agg => ({ amount: 0, cost: 0, units: 0, orders: new Set() });

export function salesReport(db: Database, period: Period) {
  const inPeriod = (o: Order) => {
    const t = new Date(o.createdAt).getTime();
    return SOLD.includes(o.status) && t >= period.from.getTime() && t <= period.to.getTime();
  };
  const orders = db.orders.filter(inPeriod);
  let estimatedCost = false;

  const byProduct = new Map<ID, Agg & { name: string; sku: string; categoryId: string }>();
  const byClient = new Map<ID, Agg & { last: string }>();
  const byCategory = new Map<string, Agg>();
  const byChannel = new Map<OrderChannel, Agg>();
  const byDay = new Map<string, Agg>();
  let amount = 0;
  let cost = 0;

  for (const o of orders) {
    const t = orderTotals(o);
    const factor = t.subtotal > 0 ? t.total / t.subtotal : 1; // reparte el descuento del pedido entre los ítems
    const c = byClient.get(o.clientId) ?? { ...agg(), last: o.createdAt };
    const ch = byChannel.get(o.channel) ?? agg();
    const day = byDay.get(dayKey(o.createdAt)) ?? agg();
    for (const it of o.items) {
      const p = db.products.find((x) => x.id === it.productId);
      const sale = itemSubtotal(it) * factor;
      let unitCost = it.unitCost;
      if (unitCost === undefined) {
        unitCost = (p?.cost ?? 0) * it.factor;
        estimatedCost = true;
      }
      const itemCost = unitCost * it.quantity;
      const units = it.quantity * it.factor;
      const catId = p?.categoryId ?? "";
      const pr = byProduct.get(it.productId) ?? { ...agg(), name: it.productName, sku: it.sku, categoryId: catId };
      const cat = byCategory.get(catId) ?? agg();
      for (const a of [pr, cat, c, ch, day]) {
        a.amount += sale;
        a.cost += itemCost;
        a.units += units;
        a.orders.add(o.id);
      }
      byProduct.set(it.productId, pr);
      byCategory.set(catId, cat);
      amount += sale;
      cost += itemCost;
    }
    if (o.createdAt > c.last) c.last = o.createdAt;
    byClient.set(o.clientId, c);
    byChannel.set(o.channel, ch);
    byDay.set(dayKey(o.createdAt), day);
  }

  const margin = (a: { amount: number; cost: number }) => (a.amount > 0 ? (a.amount - a.cost) / a.amount : 0);
  const fin = <T extends Agg>(a: T) => ({ ...a, amount: round2(a.amount), cost: round2(a.cost), profit: round2(a.amount - a.cost), margin: margin(a), orderCount: a.orders.size });

  // Serie diaria continua (días sin ventas en cero).
  const days: { key: string; label: string; importe: number; pedidos: number }[] = [];
  const cur = new Date(period.from);
  const last = Math.min(period.to.getTime(), Date.now());
  while (cur.getTime() <= last) {
    const k = dayKey(cur);
    const a = byDay.get(k);
    days.push({ key: k, label: cur.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" }), importe: round2(a?.amount ?? 0), pedidos: a?.orders.size ?? 0 });
    cur.setDate(cur.getDate() + 1);
  }

  const portal = byChannel.get("portal")?.orders.size ?? 0;
  return {
    orders: orders.length,
    amount: round2(amount),
    profit: round2(amount - cost),
    margin: margin({ amount, cost }),
    average: orders.length ? round2(amount / orders.length) : 0,
    portalShare: orders.length ? portal / orders.length : 0,
    activeClients: byClient.size,
    estimatedCost,
    days,
    products: [...byProduct.entries()].map(([id, a]) => ({ id, ...fin(a) })).sort((a, b) => b.amount - a.amount),
    clients: [...byClient.entries()].map(([id, a]) => ({ id, name: db.clients.find((c) => c.id === id)?.name ?? "—", ...fin(a) })).sort((a, b) => b.amount - a.amount),
    categories: [...byCategory.entries()].map(([id, a]) => ({ id, name: db.categories.find((c) => c.id === id)?.name ?? "Sin categoría", ...fin(a) })).sort((a, b) => b.amount - a.amount),
    channels: [...byChannel.entries()].map(([id, a]) => ({ id, ...fin(a) })).sort((a, b) => b.orderCount - a.orderCount),
  };
}

export type SalesReport = ReturnType<typeof salesReport>;
