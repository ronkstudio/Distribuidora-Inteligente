/**
 * Cuenta corriente y cobranza.
 * - La deuda nace cuando el pedido se ENTREGA (no al cargarlo).
 * - Los cobros se registran a mano. Si el cobro indica un pedido, se aplica a ese
 *   pedido; el resto se imputa a la deuda más antigua (FIFO), como en una cuenta corriente.
 * - Saldo positivo = el cliente debe; negativo = saldo a favor.
 */
import type { Database, ID, Order, Payment, PaymentMethod } from "../domain/types.ts";
import { orderCode, round2 } from "../utils/format.ts";
import { nowISO, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";
import { orderTotals } from "./pricing.ts";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  cheque: "Cheque",
  otro: "Otro",
};

const deliveredAt = (o: Order) => o.deliveredAt ?? o.updatedAt;

export type PayState = "pagado" | "parcial" | "pendiente";

export interface AccountLine {
  kind: "entrega" | "pago";
  at: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  orderId?: ID;
  paymentId?: ID;
}

/** Estado de la cuenta de un cliente: saldo, pedidos impagos y movimientos. */
export function clientAccount(db: Database, clientId: ID, now = Date.now()) {
  const delivered = db.orders
    .filter((o) => o.clientId === clientId && o.status === "entregado")
    .sort((a, b) => deliveredAt(a).localeCompare(deliveredAt(b)) || a.number - b.number);
  const payments = db.payments.filter((p) => p.clientId === clientId).sort((a, b) => a.at.localeCompare(b.at));
  const paidTotal = round2(payments.reduce((s, p) => s + p.amount, 0));

  // 1) Cobros asociados a un pedido: se aplican primero a ese pedido.
  // 2) El resto (cobros sueltos o excedentes) se imputa FIFO a las entregas más antiguas.
  const totals = new Map(delivered.map((o) => [o.id, orderTotals(o).total]));
  const paidBy = new Map<ID, number>();
  let pool = 0;
  for (const p of payments) {
    const t = p.orderId ? totals.get(p.orderId) : undefined;
    if (t === undefined) {
      pool += p.amount;
      continue;
    }
    const already = paidBy.get(p.orderId!) ?? 0;
    const apply = Math.min(p.amount, Math.max(0, t - already));
    paidBy.set(p.orderId!, round2(already + apply));
    pool += p.amount - apply;
  }
  pool = round2(pool);
  const orders = delivered.map((o) => {
    const total = totals.get(o.id)!;
    const direct = paidBy.get(o.id) ?? 0;
    const extra = round2(Math.min(total - direct, Math.max(0, pool)));
    pool = round2(pool - extra);
    const paid = round2(direct + extra);
    const due = round2(total - paid);
    const state: PayState = due <= 0.009 ? "pagado" : paid > 0 ? "parcial" : "pendiente";
    return { order: o, total, paid, due, state, days: Math.floor((now - new Date(deliveredAt(o)).getTime()) / 86400000) };
  });
  const debt = round2(orders.reduce((s, x) => s + x.total, 0));
  const balance = round2(debt - paidTotal);
  const unpaid = orders.filter((x) => x.due > 0.009);

  // Movimientos con saldo acumulado (más recientes primero).
  const events = [
    ...delivered.map((o) => ({ kind: "entrega" as const, at: deliveredAt(o), description: `Entrega ${orderCode(o.number)}`, debit: orderTotals(o).total, credit: 0, orderId: o.id })),
    ...payments.map((p) => ({ kind: "pago" as const, at: p.at, description: `Cobro · ${PAYMENT_METHOD_LABEL[p.method]}${p.note ? ` · ${p.note}` : ""}`, debit: 0, credit: p.amount, paymentId: p.id })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  let run = 0;
  const lines: AccountLine[] = events.map((e) => {
    run = round2(run + e.debit - e.credit);
    return { ...e, balance: run };
  });

  const client = db.clients.find((c) => c.id === clientId);
  const limit = client?.creditLimit;
  return {
    balance,
    debt,
    paidTotal,
    orders,
    unpaid,
    oldestDueDays: unpaid.length ? Math.max(...unpaid.map((x) => x.days)) : 0,
    lines: lines.reverse(),
    payments,
    creditLimit: limit,
    /** Crédito disponible (undefined = sin límite). */
    creditAvailable: typeof limit === "number" && limit > 0 ? round2(limit - balance) : undefined,
  };
}

/** Estado de cobro de un pedido entregado (undefined si no está entregado). */
export function orderPayment(db: Database, order: Order) {
  if (order.status !== "entregado") return undefined;
  return clientAccount(db, order.clientId).orders.find((x) => x.order.id === order.id);
}

/** Resumen de cuentas por cobrar de todos los clientes, mayor deuda primero. */
export function receivables(db: Database, now = Date.now()) {
  const rows = db.clients
    .map((c) => ({ client: c, ...clientAccount(db, c.id, now) }))
    .filter((r) => Math.abs(r.balance) > 0.009 || r.unpaid.length);
  const owing = rows.filter((r) => r.balance > 0.009);
  return {
    rows: rows.sort((a, b) => b.balance - a.balance),
    total: round2(owing.reduce((s, r) => s + r.balance, 0)),
    overdue30: round2(owing.reduce((s, r) => s + r.unpaid.filter((u) => u.days > 30).reduce((n, u) => n + u.due, 0), 0)),
    clients: owing.length,
  };
}

export interface PaymentInput {
  clientId: ID;
  amount: number;
  method: PaymentMethod;
  note?: string;
  orderId?: ID;
  at?: string;
}

export function registerPayment(db: Database, input: PaymentInput): Payment {
  const client = db.clients.find((c) => c.id === input.clientId);
  if (!client) throw new Error("Cliente inexistente");
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Ingresá un importe mayor a cero");
  const p: Payment = { id: uid("pay"), at: input.at ?? nowISO(), clientId: client.id, amount, method: input.method, note: input.note?.trim() || undefined, orderId: input.orderId };
  db.payments.unshift(p);
  const order = input.orderId ? db.orders.find((o) => o.id === input.orderId) : undefined;
  if (order) order.history.unshift({ id: uid("ev"), at: p.at, type: "nota", description: `Cobro registrado: $${amount} (${PAYMENT_METHOD_LABEL[p.method]})`, actor: "Administrador" });
  logAudit(db, "cobranza", "alta", `Cobro de $${amount} a ${client.name} (${PAYMENT_METHOD_LABEL[p.method]})${order ? ` · ${orderCode(order.number)}` : ""}`, client.id, p.at);
  return p;
}

/** Anula un cobro cargado por error (queda en el historial). */
export function deletePayment(db: Database, paymentId: ID) {
  const p = db.payments.find((x) => x.id === paymentId);
  if (!p) throw new Error("Cobro inexistente");
  db.payments = db.payments.filter((x) => x.id !== paymentId);
  const client = db.clients.find((c) => c.id === p.clientId);
  logAudit(db, "cobranza", "baja", `Cobro anulado: $${p.amount} de ${client?.name ?? "—"} (registrado el ${p.at.slice(0, 10)})`, p.clientId);
}
