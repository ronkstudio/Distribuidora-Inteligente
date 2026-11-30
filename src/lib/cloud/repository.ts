"use client";

import type { Database, Settings } from "../domain/types.ts";
import { createSeedDatabase } from "../data/seed.ts";
import { normalize } from "../data/repository.ts";
import { TABLES, buildSaveOps, dbFromRows, emptyRows, revsFromRows, rowsFromDb, type CompanyRow, type Revs, type Row, type Rows, type SaveResult, type Table } from "./mapping.ts";
import { supabase } from "./supabase.ts";

const PAGE = 1000; // máximo de filas por consulta en Supabase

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

/** La plataforma suspendió o dio de baja la cuenta: los datos siguen guardados pero no se pueden usar. */
export class AccountBlockedError extends Error {
  constructor(public status: "suspendida" | "baja") {
    super(status === "baja" ? "La cuenta de esta distribuidora está dada de baja." : "La cuenta de esta distribuidora está suspendida.");
  }
}

export async function accountStatus(companyId: string): Promise<string | null> {
  const { data, error } = await supabase().rpc("estado_cuenta", { p_company: companyId });
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function loadCompany(companyId: string): Promise<{ db: Database; rows: Rows; company: CompanyRow; revs: Revs; dataVersion: number }> {
  const sb = supabase();
  // Con la cuenta bloqueada la base no devuelve datos: mejor avisar que mostrar todo vacío.
  const status = await accountStatus(companyId);
  if (status === "suspendida" || status === "baja") throw new AccountBlockedError(status);
  const { data: company, error } = await sb.from("companies").select("id, name, settings, next_order_number, rev, data_version").eq("id", companyId).single();
  if (error) throw error;
  const raw = emptyRows();
  await Promise.all(
    TABLES.map(async (t) => {
      raw[t] = await fetchAll(t, companyId);
    }),
  );
  const db = normalize(dbFromRows(company as CompanyRow, raw, createSeedDatabase().settings));
  return {
    db,
    // Foto de lo guardado, armada con la misma traducción que se usa para guardar.
    rows: rowsFromDb(db, companyId),
    company: company as CompanyRow,
    revs: revsFromRows(raw, { id: companyId, rev: company.rev as number }),
    dataVersion: Number(company.data_version ?? 0),
  };
}

/**
 * Guarda lo que cambió entre dos fotos, en una sola transacción (todo o nada).
 * Si otra persona modificó lo mismo, la base rechaza con el código DI409.
 */
export async function saveChanges(
  companyId: string,
  prev: Rows,
  next: Rows,
  prevSettings: Settings | null,
  nextSettings: Settings,
  revs: Revs,
  knownVersion: number | null,
): Promise<SaveResult | null> {
  const ops = buildSaveOps(companyId, prev, next, prevSettings, nextSettings, revs);
  if (!ops.length) return null;
  const { data, error } = await supabase().rpc("guardar_cambios", { p_company: companyId, p_ops: ops, p_known_version: knownVersion });
  if (error) throw error;
  return data as SaveResult;
}

/** Número que sube con cada guardado de la distribuidora (de cualquier persona o del portal). */
export async function fetchDataVersion(companyId: string): Promise<number> {
  const { data, error } = await supabase().from("companies").select("data_version").eq("id", companyId).single();
  if (error) throw error;
  return Number(data.data_version ?? 0);
}

/** Sube una base completa a una distribuidora recién creada (datos de ejemplo o vacía). */
export async function uploadInitial(companyId: string, db: Database) {
  await saveChanges(companyId, emptyRows(), rowsFromDb(db, companyId), null, db.settings, {}, null);
}

/**
 * Corta el acceso de todos los celulares que entraron con el enlace de un comercio y
 * deja un enlace nuevo, en un solo paso.
 */
export async function revokePortalAccess(companyId: string, clientId: string, newToken: string) {
  const { error } = await supabase().rpc("cortar_acceso_portal", { p_company: companyId, p_client: clientId, p_token: newToken });
  if (error) throw error;
}

/** Borra productos, clientes, pedidos, cobros, listas e historial (solo el dueño). Conserva equipo y configuración. */
export async function startFromScratch(companyId: string) {
  const { error } = await supabase().rpc("empezar_de_cero", { p_company: companyId });
  if (error) throw error;
}

export async function countPortalAccess(companyId: string, clientId: string) {
  const { count, error } = await supabase().from("client_members").select("user_id", { count: "exact", head: true }).eq("company_id", companyId).eq("client_id", clientId);
  if (error) throw error;
  return count ?? 0;
}
