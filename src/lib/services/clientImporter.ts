/**
 * Importación y exportación de clientes en CSV, con el mismo criterio que el catálogo:
 * se identifica cada cliente por CUIT (si tiene) o por nombre comercial; si existe se
 * actualiza, si no se crea. La lista de precios se indica por nombre.
 */
import type { Client, Database, ID } from "../domain/types.ts";
import { norm } from "../utils/id.ts";
import { logAudit } from "./audit.ts";
import { createClient, validateClient, type ClientInput } from "./catalog.ts";
import { parseCsv, parseNumber } from "./importer.ts";

export const CLIENT_CSV_COLUMNS = ["nombre", "razon_social", "cuit", "contacto", "telefono", "email", "direccion", "localidad", "lista_de_precios", "limite_credito", "notas", "activo"] as const;
type Col = (typeof CLIENT_CSV_COLUMNS)[number];

const ALIASES: Record<Col, string[]> = {
  nombre: ["nombre", "nombre_comercial", "comercio", "cliente", "fantasia"],
  razon_social: ["razon_social", "razon"],
  cuit: ["cuit", "cuil", "dni"],
  contacto: ["contacto", "nombre_contacto", "responsable"],
  telefono: ["telefono", "tel", "celular", "whatsapp"],
  email: ["email", "mail", "correo"],
  direccion: ["direccion", "domicilio", "calle"],
  localidad: ["localidad", "ciudad", "barrio", "zona"],
  lista_de_precios: ["lista_de_precios", "lista", "lista_precios"],
  limite_credito: ["limite_credito", "limite", "credito"],
  notas: ["notas", "observaciones", "comentarios"],
  activo: ["activo", "habilitado"],
};

export interface ClientImportRow {
  line: number;
  name: string;
  action: "crear" | "actualizar" | "error";
  errors: string[];
  changes: string[];
  input?: ClientInput;
  existingId?: ID;
}

export function planClientImport(db: Database, text: string) {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [] as ClientImportRow[], missingColumns: ["nombre", "telefono", "direccion", "localidad"] };
  const header = table[0].map((h) => norm(h).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const idx = {} as Record<Col, number>;
  header.forEach((h, i) => {
    const col = (Object.keys(ALIASES) as Col[]).find((c) => ALIASES[c].includes(h));
    if (col && idx[col] === undefined) idx[col] = i;
  });
  const missingColumns = (["nombre"] as const).filter((c) => idx[c] === undefined);
  if (missingColumns.length) return { rows: [] as ClientImportRow[], missingColumns };

  const defaultList = db.priceLists[0]?.id ?? "";
  const seen = new Map<string, number>();
  const rows = table.slice(1).map((r, n): ClientImportRow => {
    const get = (c: Col) => (idx[c] === undefined ? undefined : (r[idx[c]] ?? "").trim());
    const line = n + 2;
    const name = get("nombre") ?? "";
    const cuit = get("cuit") ?? "";
    const errors: string[] = [];
    const key = cuit ? `cuit:${cuit.replace(/\D/g, "")}` : `n:${norm(name)}`;
    if (seen.has(key)) errors.push(`Cliente repetido (también en la línea ${seen.get(key)})`);
    seen.set(key, line);
    const existing: Client | undefined =
      (cuit && db.clients.find((c) => c.cuit && c.cuit.replace(/\D/g, "") === cuit.replace(/\D/g, ""))) || db.clients.find((c) => norm(c.name) === norm(name));

    const listName = get("lista_de_precios");
    const list = listName ? db.priceLists.find((l) => norm(l.name) === norm(listName) || norm(l.name).includes(norm(listName))) : undefined;
    if (listName && !list) errors.push(`No existe la lista de precios "${listName}"`);
    const limit = parseNumber(get("limite_credito"));
    if (limit !== undefined && (Number.isNaN(limit) || limit < 0)) errors.push("Límite de crédito inválido");
    const active = get("activo");

    const input: ClientInput = {
      name: name || existing?.name || "",
      legalName: get("razon_social") ?? existing?.legalName,
      cuit: cuit || existing?.cuit,
      contactName: get("contacto") || existing?.contactName || name,
      phone: get("telefono") || existing?.phone || "",
      email: get("email") ?? existing?.email,
      address: get("direccion") || existing?.address || "",
      city: get("localidad") || existing?.city || "",
      priceListId: list?.id ?? existing?.priceListId ?? defaultList,
      active: active ? !/^(no|n|0|false|inactivo)$/i.test(active) : existing?.active ?? true,
      notes: get("notas") ?? existing?.notes,
      creditLimit: limit !== undefined && !Number.isNaN(limit) ? (limit > 0 ? limit : undefined) : existing?.creditLimit,
    };
    if (!errors.length) errors.push(...Object.values(validateClient(db, input, existing?.id)));

    const changes: string[] = [];
    if (existing && !errors.length) {
      for (const [k, label] of [["name", "nombre"], ["legalName", "razón social"], ["cuit", "CUIT"], ["contactName", "contacto"], ["phone", "teléfono"], ["email", "email"], ["address", "dirección"], ["city", "localidad"], ["priceListId", "lista"], ["creditLimit", "límite"], ["notes", "notas"], ["active", "estado"]] as const) {
        if ((input[k] ?? "") !== (existing[k] ?? "")) changes.push(label);
      }
    }
    return { line, name: input.name, action: errors.length ? "error" : existing ? "actualizar" : "crear", errors, changes, input, existingId: existing?.id };
  });
  return { rows, missingColumns: [] as string[] };
}

export function applyClientImport(db: Database, text: string) {
  const { rows, missingColumns } = planClientImport(db, text);
  if (missingColumns.length) throw new Error(`Faltan columnas obligatorias: ${missingColumns.join(", ")}`);
  const valid = rows.filter((r) => r.action !== "error" && r.input);
  if (!valid.length) throw new Error("No hay filas válidas para importar");
  let created = 0;
  let updated = 0;
  for (const r of valid) {
    if (r.existingId) {
      if (!r.changes.length) continue;
      Object.assign(db.clients.find((c) => c.id === r.existingId)!, r.input);
      updated++;
    } else {
      createClient(db, r.input!);
      created++;
    }
  }
  logAudit(db, "cliente", "importacion", `Importación CSV de clientes: ${created} creados, ${updated} actualizados${rows.length - valid.length ? `, ${rows.length - valid.length} filas con error omitidas` : ""}`);
  return { created, updated, skipped: rows.length - valid.length };
}

export function clientsCsvRows(db: Database) {
  return db.clients.map((c) => [
    c.name,
    c.legalName ?? "",
    c.cuit ?? "",
    c.contactName,
    c.phone,
    c.email ?? "",
    c.address,
    c.city,
    db.priceLists.find((l) => l.id === c.priceListId)?.name ?? "",
    c.creditLimit ?? "",
    c.notes ?? "",
    c.active ? "si" : "no",
  ]);
}
