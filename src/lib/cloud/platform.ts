"use client";

import { supabase } from "./supabase.ts";

/** Estado de una distribuidora como cliente de la plataforma. */
export type AccountStatus = "prueba" | "activa" | "suspendida" | "baja";
export type PaymentMethod = "transferencia" | "efectivo" | "mercadopago" | "tarjeta" | "otro";

export const STATUS_LABEL: Record<AccountStatus, string> = { prueba: "En prueba", activa: "Activa", suspendida: "Suspendida", baja: "De baja" };
export const STATUS_TONE: Record<AccountStatus, "blue" | "green" | "orange" | "slate"> = { prueba: "blue", activa: "green", suspendida: "orange", baja: "slate" };
export const METHOD_LABEL: Record<PaymentMethod, string> = { transferencia: "Transferencia", efectivo: "Efectivo", mercadopago: "Mercado Pago", tarjeta: "Tarjeta", otro: "Otro" };

export interface PlatformCompany {
  companyId: string;
  name: string;
  createdAt: string;
  ownerEmail: string | null;
  members: number;
  products: number;
  clients: number;
  orders: number;
  orders30d: number;
  portalOrders30d: number;
  lastActivity: string;
  status: AccountStatus;
  monthlyFee: number;
  trialUntil: string | null;
  notes: string;
  paidTotal: number;
  lastPaidOn: string | null;
  lastPeriod: string | null;
}

export interface PlatformPayment {
  id: string;
  companyId: string | null;
  companyName: string;
  amount: number;
  paidOn: string;
  period: string;
  method: PaymentMethod;
  note: string;
}

/** Período "YYYY-MM" de una fecha (por defecto, hoy). */
export function periodOf(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function fmtPeriod(p: string) {
  const [y, m] = p.split("-").map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** ¿Pagó el mes en curso? Solo aplica a distribuidoras activas con cuota. */
export function paymentState(c: PlatformCompany, payments: PlatformPayment[], period = periodOf()): "al_dia" | "debe" | "no_aplica" {
  if (c.status !== "activa" || c.monthlyFee <= 0) return "no_aplica";
  return payments.some((p) => p.companyId === c.companyId && p.period === period) ? "al_dia" : "debe";
}

/** Días que faltan para que termine la prueba (negativo si ya venció). */
export function trialDaysLeft(c: PlatformCompany, now = new Date()) {
  if (c.status !== "prueba" || !c.trialUntil) return null;
  const end = new Date(`${c.trialUntil}T23:59:59`);
  return Math.ceil((end.getTime() - now.getTime()) / 86400000);
}

export async function isPlatformAdmin(): Promise<boolean> {
  const { data, error } = await supabase().rpc("plataforma_soy_admin");
  if (error) throw error;
  return data === true;
}

export async function listCompanies(): Promise<PlatformCompany[]> {
  const { data, error } = await supabase().rpc("plataforma_distribuidoras");
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    companyId: String(r.company_id),
    name: String(r.name),
    createdAt: String(r.created_at),
    ownerEmail: (r.owner_email as string) ?? null,
    members: Number(r.members),
    products: Number(r.products),
    clients: Number(r.clients),
    orders: Number(r.orders),
    orders30d: Number(r.orders_30d),
    portalOrders30d: Number(r.portal_orders_30d),
    lastActivity: String(r.last_activity),
    status: r.status as AccountStatus,
    monthlyFee: Number(r.monthly_fee),
    trialUntil: (r.trial_until as string) ?? null,
    notes: String(r.notes ?? ""),
    paidTotal: Number(r.paid_total),
    lastPaidOn: (r.last_paid_on as string) ?? null,
    lastPeriod: (r.last_period as string) ?? null,
  }));
}

export async function listPayments(companyId?: string): Promise<PlatformPayment[]> {
  const { data, error } = await supabase().rpc("plataforma_pagos", { p_company: companyId ?? null });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    companyId: (r.company_id as string) ?? null,
    companyName: String(r.company_name),
    amount: Number(r.amount),
    paidOn: String(r.paid_on),
    period: String(r.period),
    method: r.method as PaymentMethod,
    note: String(r.note ?? ""),
  }));
}

export async function saveAccount(companyId: string, a: { status: AccountStatus; monthlyFee: number; trialUntil: string | null; notes: string }) {
  const { error } = await supabase().rpc("plataforma_guardar_cuenta", {
    p_company: companyId,
    p_status: a.status,
    p_monthly_fee: a.monthlyFee,
    p_trial_until: a.trialUntil || null,
    p_notes: a.notes,
  });
  if (error) throw error;
}

export async function registerPayment(companyId: string, p: { amount: number; paidOn: string; period: string; method: PaymentMethod; note: string }) {
  const { error } = await supabase().rpc("plataforma_registrar_pago", {
    p_company: companyId,
    p_amount: p.amount,
    p_paid_on: p.paidOn,
    p_period: p.period,
    p_method: p.method,
    p_note: p.note,
  });
  if (error) throw error;
}

export async function deletePayment(id: string) {
  const { error } = await supabase().rpc("plataforma_borrar_pago", { p_id: id });
  if (error) throw error;
}
