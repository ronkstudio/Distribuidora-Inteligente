"use client";

import type { Database, Settings } from "../domain/types.ts";
import { createSeedDatabase } from "../data/seed.ts";
import { normalize } from "../data/repository.ts";
import { TABLES, dbFromRows, diffRows, emptyRows, orderFromRow, rowKey, rowsFromDb, settingsForCloud, type CompanyRow, type Row, type Rows, type Table } from "./mapping.ts";
import { supabase } from "./supabase.ts";

const PAGE = 1000; // máximo de filas por consulta en Supabase
const BATCH = 400;

export interface Membership {
  companyId: string;
  companyName: string;
  role: "dueno" | "administracion" | "deposito" | "chofer";
}

/** Distribuidoras de las que la cuenta forma parte. */
export async function myCompanies(): Promise<Membership[]> {
  const sb = supabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return [];
  const { data, error } = await sb.from("company_members").select("company_id, role, companies(name)").eq("user_id", auth.user.id);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    companyId: r.company_id as string,
    role: r.role as Membership["role"],
    companyName: ((r.companies as unknown as { name: string } | null)?.name ?? "Distribuidora") as string,
  }));
}

function orderColumn(table: Table) {
  return table === "price_list_prices" ? ["price_list_id", "product_id"] : ["id"];
}

/** Lee una tabla completa de la distribuidora, de a páginas (la API corta en 1000 filas). */
async function fetchAll(table: Table, companyId: string, columns = "*", filter?: (q: any) => any): Promise<Row[]> {
  const sb = supabase();
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select(columns).eq("company_id", companyId);
    if (filter) q = filter(q);
    for (const c of orderColumn(table)) q = q.order(c);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

export async function loadCompany(companyId: string): Promise<{ db: Database; rows: Rows; company: CompanyRow }> {
  const sb = supabase();
  const { data: company, error } = await sb.from("companies").select("id, name, settings, next_order_number").eq("id", companyId).single();
  if (error) throw error;
  const rows = emptyRows();
  await Promise.all(
    TABLES.map(async (t) => {
      rows[t] = await fetchAll(t, companyId);
    }),
  );
  const db = normalize(dbFromRows(company as CompanyRow, rows, createSeedDatabase().settings));
  // Foto de lo guardado, armada con la misma traducción que se usa para guardar.
  return { db, rows: rowsFromDb(db, companyId), company: company as CompanyRow };
}

export interface PushResult {
  /** Pedidos nuevos a los que la base les asignó otro número (alguien usó el propuesto). */
  renumbered: { id: string; number: number }[];
  nextOrderNumber?: number;
}

/** Guarda solo lo que cambió entre dos fotos. Bajas de hijos a padres, altas de padres a hijos. */
export async function pushChanges(companyId: string, prev: Rows, next: Rows, prevSettings: Settings | null, nextSettings: Settings): Promise<PushResult> {
  const sb = supabase();
  const diffs = diffRows(prev, next);

  for (const d of [...diffs].reverse()) {
    if (!d.deletes.length) continue;
    if (d.table === "price_list_prices") {
      const byList = new Map<string, string[]>();
      for (const k of d.deletes) {
        const [l, p] = k.split("|");
        byList.set(l, [...(byList.get(l) ?? []), p]);
      }
      for (const [l, ps] of byList) {
        for (let i = 0; i < ps.length; i += BATCH) {
          const { error } = await sb.from("price_list_prices").delete().eq("company_id", companyId).eq("price_list_id", l).in("product_id", ps.slice(i, i + BATCH));
          if (error) throw error;
        }
      }
    } else {
      for (let i = 0; i < d.deletes.length; i += BATCH) {
        const { error } = await sb.from(d.table).delete().eq("company_id", companyId).in("id", d.deletes.slice(i, i + BATCH));
        if (error) throw error;
      }
    }
  }

  const prevOrderIds = new Set(prev.orders.map((r) => rowKey("orders", r)));
  const newOrders: Row[] = [];
  for (const d of diffs) {
    if (!d.upserts.length) continue;
    let rows = d.upserts;
    if (d.table === "orders") {
      // Los nuevos en orden de número: así la base respeta la numeración propuesta.
      rows = [...rows].sort((a, b) => Number(a.number) - Number(b.number));
      newOrders.push(...rows.filter((r) => !prevOrderIds.has(String(r.id))));
    }
    const onConflict = d.table === "price_list_prices" ? "company_id,price_list_id,product_id" : "company_id,id";
    for (let i = 0; i < rows.length; i += BATCH) {
      const { error } = await sb.from(d.table).upsert(rows.slice(i, i + BATCH), { onConflict, ignoreDuplicates: d.table === "audit_log" });
      if (error) throw error;
    }
  }

  const s = JSON.stringify(settingsForCloud(nextSettings));
  if (!prevSettings || s !== JSON.stringify(settingsForCloud(prevSettings))) {
    const { error } = await sb.from("companies").update({ settings: JSON.parse(s), name: nextSettings.businessName }).eq("id", companyId);
    if (error) throw error;
  }

  const result: PushResult = { renumbered: [] };
  if (newOrders.length) {
    const { data, error } = await sb.from("orders").select("id, number").eq("company_id", companyId).in("id", newOrders.map((r) => r.id as string));
    if (error) throw error;
    const proposed = new Map(newOrders.map((r) => [String(r.id), Number(r.number)]));
    result.renumbered = (data ?? []).filter((r) => proposed.get(r.id) !== r.number).map((r) => ({ id: r.id as string, number: r.number as number }));
    const { data: c } = await sb.from("companies").select("next_order_number").eq("id", companyId).single();
    result.nextOrderNumber = c?.next_order_number as number | undefined;
  }
  return result;
}

/**
 * Pedidos que cambiaron en la base desde la última lectura (sobre todo los que entran
 * por el portal). Devuelve los pedidos completos que hay que reemplazar o agregar.
 */
export async function fetchChangedOrders(companyId: string, local: Database) {
  const light = await fetchAll("orders", companyId, "id, updated_at");
  const known = new Map(local.orders.map((o) => [o.id, o.updatedAt]));
  const changed = light.filter((r) => known.get(String(r.id)) !== new Date(String(r.updated_at)).toISOString()).map((r) => String(r.id));
  const sb = supabase();
  const { data: c } = await sb.from("companies").select("next_order_number").eq("id", companyId).single();
  if (!changed.length) return { orders: [], nextOrderNumber: c?.next_order_number as number | undefined };
  const orders = [];
  for (let i = 0; i < changed.length; i += BATCH) {
    const ids = changed.slice(i, i + BATCH);
    const [o, it] = await Promise.all([
      sb.from("orders").select("*").eq("company_id", companyId).in("id", ids),
      sb.from("order_items").select("*").eq("company_id", companyId).in("order_id", ids),
    ]);
    if (o.error) throw o.error;
    if (it.error) throw it.error;
    for (const r of o.data ?? []) orders.push(orderFromRow(r as Row, ((it.data ?? []) as Row[]).filter((x) => x.order_id === r.id)));
  }
  return { orders, nextOrderNumber: c?.next_order_number as number | undefined };
}

/** Sube una base completa a una distribuidora recién creada (datos de ejemplo o vacía). */
export async function uploadInitial(companyId: string, db: Database) {
  await pushChanges(companyId, emptyRows(), rowsFromDb(db, companyId), null, db.settings);
}

/**
 * Corta el acceso de todos los celulares que entraron con el enlace de un comercio.
 * Primero cambia el enlace (así nadie vuelve a entrar con el viejo) y después borra los accesos.
 */
export async function revokePortalAccess(companyId: string, clientId: string, newToken: string) {
  const sb = supabase();
  const up = await sb.from("clients").update({ portal_token: newToken }).eq("company_id", companyId).eq("id", clientId);
  if (up.error) throw up.error;
  const { error } = await sb.from("client_members").delete().eq("company_id", companyId).eq("client_id", clientId);
  if (error) throw error;
}

export async function countPortalAccess(companyId: string, clientId: string) {
  const { count, error } = await supabase().from("client_members").select("user_id", { count: "exact", head: true }).eq("company_id", companyId).eq("client_id", clientId);
  if (error) throw error;
  return count ?? 0;
}
