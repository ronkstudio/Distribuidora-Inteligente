import { OPEN_STATUSES } from "../domain/constants.ts";
import type { Database, ID, Order } from "../domain/types.ts";
import { dayKey } from "../utils/format.ts";
import { stockLevel } from "./inventory.ts";
import { orderTotals } from "./pricing.ts";
import { orderWarnings } from "./validation.ts";

export function dashboardStats(db: Database, now = new Date()) {
  const today = dayKey(now);
  const todays = db.orders.filter((o) => dayKey(o.createdAt) === today);
  const count = (s: Order["status"]) => db.orders.filter((o) => o.status === s).length;
  const soldToday = todays.filter((o) => o.status !== "cancelado").reduce((s, o) => s + orderTotals(o).total, 0);
  const low = db.products.filter((p) => p.active && stockLevel(p) === "bajo");
  const out = db.products.filter((p) => p.active && stockLevel(p) === "agotado");

  const days: { key: string; label: string; pedidos: number; importe: number }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const os = db.orders.filter((o) => dayKey(o.createdAt) === k && o.status !== "cancelado");
    days.push({
      key: k,
      label: i === 0 ? "Hoy" : d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric" }),
      pedidos: os.length,
      importe: Math.round(os.reduce((s, o) => s + orderTotals(o).total, 0)),
    });
  }

  const flagged = db.orders
    .filter((o) => OPEN_STATUSES.includes(o.status))
    .map((o) => ({ order: o, warnings: orderWarnings(db, o) }))
    .filter((x) => x.warnings.length > 0);

  return {
    todayCount: todays.length,
    pendingReview: count("pendiente_revision") + count("recibido"),
    received: count("recibido"),
    confirmed: count("confirmado"),
    preparing: count("en_preparacion") + count("listo"),
    delivered: count("entregado"),
    soldToday,
    activeClients: db.clients.filter((c) => c.active).length,
    lowStock: low,
    outOfStock: out,
    days,
    flagged,
  };
}

export function clientStats(db: Database, clientId: ID) {
  const orders = db.orders.filter((o) => o.clientId === clientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const valid = orders.filter((o) => o.status !== "cancelado");
  const totals = valid.map((o) => orderTotals(o).total);
  const total = totals.reduce((a, b) => a + b, 0);
  const products = new Map<ID, { productId: ID; name: string; units: number; times: number }>();
  for (const o of valid)
    for (const i of o.items) {
      const e = products.get(i.productId) ?? { productId: i.productId, name: i.productName, units: 0, times: 0 };
      e.units += i.quantity * i.factor;
      e.times += 1;
      products.set(i.productId, e);
    }
  let frequencyDays: number | null = null;
  if (valid.length >= 2) {
    const first = new Date(valid[valid.length - 1].createdAt).getTime();
    const last = new Date(valid[0].createdAt).getTime();
    frequencyDays = Math.max(1, Math.round((last - first) / 86400000 / (valid.length - 1)));
  }
  return {
    orders,
    count: valid.length,
    total,
    average: valid.length ? total / valid.length : 0,
    lastOrder: orders[0],
    frequencyDays,
    topProducts: [...products.values()].sort((a, b) => b.times - a.times || b.units - a.units).slice(0, 8),
  };
}

export interface ReorderSignal {
  clientId: ID;
  name: string;
  contactName: string;
  phone: string;
  frequencyDays: number;
  daysSince: number;
  /** atrasado: superó su frecuencia habitual · le_toca: le corresponde hoy o mañana. */
  kind: "atrasado" | "le_toca";
  average: number;
  lastOrderId: ID;
}

/**
 * Clientes que deberían estar pidiendo según su frecuencia habitual.
 * Regla: con 2+ pedidos, si pasaron más días que su frecuencia × 1,25 (mínimo 2 días
 * extra) está "atrasado"; si le toca en las próximas 24 h, "le toca". Sin pedidos abiertos.
 */
export function reorderSignals(db: Database, now = Date.now()): ReorderSignal[] {
  const out: ReorderSignal[] = [];
  for (const c of db.clients) {
    if (!c.active) continue;
    const st = clientStats(db, c.id);
    if (!st.frequencyDays || !st.lastOrder) continue;
    const hasOpen = st.orders.some((o) => o.status !== "entregado" && o.status !== "cancelado");
    if (hasOpen) continue;
    const lastValid = st.orders.find((o) => o.status !== "cancelado");
    if (!lastValid) continue;
    const daysSince = Math.floor((now - new Date(lastValid.createdAt).getTime()) / 86400000);
    const late = daysSince > Math.max(st.frequencyDays * 1.25, st.frequencyDays + 2);
    const due = !late && daysSince >= st.frequencyDays - 1;
    if (!late && !due) continue;
    out.push({ clientId: c.id, name: c.name, contactName: c.contactName, phone: c.phone, frequencyDays: st.frequencyDays, daysSince, kind: late ? "atrasado" : "le_toca", average: st.average, lastOrderId: lastValid.id });
  }
  return out.sort((a, b) => (a.kind === b.kind ? b.daysSince / b.frequencyDays - a.daysSince / a.frequencyDays : a.kind === "atrasado" ? -1 : 1));
}
