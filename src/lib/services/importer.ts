/**
 * Importación y exportación del catálogo en CSV (Excel / Google Sheets).
 * Flujo: exportar → editar en la planilla → importar. Se identifica por código (SKU):
 * si existe se actualiza, si no se crea. El stock de productos existentes no se toca
 * (se maneja con movimientos de inventario); el de productos nuevos entra como ingreso inicial.
 */
import type { Database, ID, Presentation, Product } from "../domain/types.ts";
import { round2 } from "../utils/format.ts";
import { norm, nowISO, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";
import { createProduct, validateProduct, type ProductInput } from "./catalog.ts";
import { setBasePrice } from "./pricing.ts";

export const CSV_COLUMNS = ["codigo", "nombre", "marca", "categoria", "contenido", "unidad", "precio", "costo", "stock", "stock_minimo", "bulto", "unidades_por_bulto", "descuento_bulto", "sinonimos", "activo"] as const;
type Col = (typeof CSV_COLUMNS)[number];

const ALIASES: Record<Col, string[]> = {
  codigo: ["codigo", "cod", "sku", "code", "articulo"],
  nombre: ["nombre", "producto", "descripcion", "name", "detalle"],
  marca: ["marca", "brand"],
  categoria: ["categoria", "rubro", "familia", "category"],
  contenido: ["contenido", "medida", "tamano", "presentacion_unidad", "size"],
  unidad: ["unidad", "unidad_base", "unit"],
  precio: ["precio", "precio_venta", "precio_lista", "price", "pvp"],
  costo: ["costo", "precio_costo", "cost"],
  stock: ["stock", "cantidad", "existencia"],
  stock_minimo: ["stock_minimo", "minimo", "min", "stock_min"],
  bulto: ["bulto", "caja", "presentacion", "pack"],
  unidades_por_bulto: ["unidades_por_bulto", "unidades_por_caja", "unidades", "factor", "x_bulto"],
  descuento_bulto: ["descuento_bulto", "descuento", "desc_bulto"],
  sinonimos: ["sinonimos", "palabras_clave", "keywords", "alias"],
  activo: ["activo", "active", "habilitado"],
};

/** Divide texto CSV respetando comillas. Detecta separador ; , o tabulador. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const first = clean.split(/\r?\n/)[0] ?? "";
  const sep = [";", "\t", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** "$ 1.234,56" → 1234.56 · "1234.56" → 1234.56 · "1.500" → 1500. Vacío → undefined. */
export function parseNumber(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  let s = raw.replace(/[$\s%]/g, "").trim();
  if (!s) return undefined;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (lastComma >= 0) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const yes = (v: string | undefined) => (v === undefined || v.trim() === "" ? undefined : !/^(no|n|0|false|inactivo)$/i.test(v.trim()));

export interface ImportRow {
  line: number;
  sku: string;
  name: string;
  action: "crear" | "actualizar" | "error";
  errors: string[];
  changes: string[];
  newCategory?: string;
  input?: ProductInput;
  existingId?: ID;
}

/** Analiza el archivo sin modificar nada: qué se crea, qué se actualiza y qué tiene errores. */
export function planImport(db: Database, text: string): { rows: ImportRow[]; missingColumns: string[]; unknownColumns: string[] } {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], missingColumns: ["codigo", "nombre", "precio"], unknownColumns: [] };
  const header = table[0].map((h) => norm(h).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const idx = {} as Record<Col, number>;
  const unknownColumns: string[] = [];
  header.forEach((h, i) => {
    const col = (Object.keys(ALIASES) as Col[]).find((c) => ALIASES[c].includes(h));
    if (col && idx[col] === undefined) idx[col] = i;
    else if (!col && h) unknownColumns.push(table[0][i]);
  });
  const missingColumns = (["codigo", "nombre", "precio"] as const).filter((c) => idx[c] === undefined);
  if (missingColumns.length) return { rows: [], missingColumns, unknownColumns };

  const seen = new Map<string, number>();
  const rows = table.slice(1).map((r, n): ImportRow => {
    const get = (c: Col) => (idx[c] === undefined ? undefined : (r[idx[c]] ?? "").trim());
    const line = n + 2;
    const sku = (get("codigo") ?? "").toUpperCase();
    const name = get("nombre") ?? "";
    const errors: string[] = [];
    if (!sku) errors.push("Falta el código");
    if (sku && seen.has(sku)) errors.push(`Código repetido (también en la línea ${seen.get(sku)})`);
    if (sku) seen.set(sku, line);
    const existing = sku ? db.products.find((p) => norm(p.sku) === norm(sku)) : undefined;

    const price = parseNumber(get("precio"));
    const cost = parseNumber(get("costo"));
    const stock = parseNumber(get("stock"));
    const min = parseNumber(get("stock_minimo"));
    const factor = parseNumber(get("unidades_por_bulto"));
    const disc = parseNumber(get("descuento_bulto"));
    for (const [label, v] of [["precio", price], ["costo", cost], ["stock", stock], ["stock mínimo", min], ["unidades por bulto", factor], ["descuento", disc]] as const) {
      if (v !== undefined && (Number.isNaN(v) || v < 0)) errors.push(`Valor inválido en ${label}`);
    }
    if (price === undefined && !existing) errors.push("Falta el precio");
    if (factor !== undefined && (!Number.isInteger(factor) || factor < 2)) errors.push("Las unidades por bulto deben ser un número entero mayor a 1");

    const catName = get("categoria") ?? "";
    const cat = catName ? db.categories.find((c) => norm(c.name) === norm(catName)) : undefined;
    const newCategory = catName && !cat ? catName : undefined;
    if (!catName && !existing) errors.push("Falta la categoría");

    // Presentaciones: se conservan las existentes; se agrega el bulto si viene y no existe.
    const presentations: Presentation[] = existing ? existing.presentations.map((p) => ({ ...p })) : [{ id: uid("pres"), name: "Unidad", factor: 1, discountPct: 0 }];
    const bultoName = get("bulto") || (factor ? `Caja x${factor}` : "");
    if (factor && factor > 1) {
      const same = presentations.find((p) => p.factor === factor);
      if (same) {
        if (disc !== undefined) same.discountPct = disc;
      } else presentations.push({ id: uid("pres"), name: bultoName || `Bulto x${factor}`, factor, discountPct: disc ?? 0 });
    }

    const base: Product | undefined = existing;
    const input: ProductInput = {
      sku,
      name: name || base?.name || "",
      brand: get("marca") ?? base?.brand ?? "",
      categoryId: cat?.id ?? (newCategory ? "__nueva__" : base?.categoryId ?? ""),
      description: base?.description ?? "",
      size: get("contenido") ?? base?.size ?? "",
      baseUnit: get("unidad") || base?.baseUnit || "unidad",
      presentations,
      price: price !== undefined ? round2(price) : base?.price ?? 0,
      cost: cost !== undefined ? round2(cost) : base?.cost ?? 0,
      minStock: min ?? base?.minStock ?? 0,
      active: yes(get("activo")) ?? base?.active ?? true,
      image: base?.image,
      keywords: get("sinonimos") !== undefined ? get("sinonimos")!.split(/[,|]/).map((k) => k.trim()).filter(Boolean) : base?.keywords ?? [],
      stock: existing ? undefined : stock ?? 0,
    };
    if (!input.name) errors.push("Falta el nombre");
    if (!errors.length) {
      // La categoría nueva se crea al importar: no cuenta como error de validación.
      const v = validateProduct(db, input, existing?.id);
      if (newCategory) delete v.categoryId;
      errors.push(...Object.values(v));
    }

    const changes: string[] = [];
    if (existing && !errors.length) {
      if (input.name !== existing.name) changes.push("nombre");
      if (input.price !== existing.price) changes.push(`precio ${existing.price} → ${input.price}`);
      if (input.cost !== existing.cost) changes.push("costo");
      if (input.brand !== existing.brand) changes.push("marca");
      if (input.categoryId !== existing.categoryId) changes.push("categoría");
      if (input.size !== existing.size) changes.push("contenido");
      if (input.minStock !== existing.minStock) changes.push("stock mínimo");
      if (input.active !== existing.active) changes.push(input.active ? "reactivado" : "desactivado");
      if (input.presentations.length !== existing.presentations.length || input.presentations.some((p, i) => p.discountPct !== existing.presentations[i]?.discountPct)) changes.push("presentaciones");
      if (input.keywords.join("|") !== existing.keywords.join("|")) changes.push("sinónimos");
      if (stock !== undefined && stock !== existing.stock) changes.push("(el stock no se modifica: usá Inventario)");
    }
    return { line, sku, name: input.name, action: errors.length ? "error" : existing ? "actualizar" : "crear", errors, changes, newCategory, input, existingId: existing?.id };
  });
  return { rows, missingColumns, unknownColumns };
}

/** Aplica las filas válidas del plan. Las filas con error se omiten. */
export function applyImport(db: Database, text: string) {
  const { rows, missingColumns } = planImport(db, text);
  if (missingColumns.length) throw new Error(`Faltan columnas obligatorias: ${missingColumns.join(", ")}`);
  const valid = rows.filter((r) => r.action !== "error" && r.input);
  if (!valid.length) throw new Error("No hay filas válidas para importar");
  const catIds = new Map<string, ID>();
  let created = 0;
  let updated = 0;
  for (const r of valid) {
    const input = { ...r.input! };
    if (r.newCategory) {
      const key = norm(r.newCategory);
      if (!catIds.has(key)) {
        const c = { id: uid("cat"), name: r.newCategory.trim() };
        db.categories.push(c);
        catIds.set(key, c.id);
        logAudit(db, "configuracion", "alta", `Categoría creada por importación: ${c.name}`, c.id);
      }
      input.categoryId = catIds.get(key)!;
    }
    if (r.existingId) {
      if (!r.changes.filter((c) => !c.startsWith("(")).length) continue;
      const p = db.products.find((x) => x.id === r.existingId)!;
      if (input.price !== p.price) setBasePrice(db, p.id, input.price, "Importación CSV");
      Object.assign(p, {
        name: input.name.trim(),
        brand: input.brand,
        categoryId: input.categoryId,
        size: input.size,
        baseUnit: input.baseUnit,
        presentations: input.presentations,
        cost: input.cost,
        minStock: input.minStock,
        active: input.active,
        keywords: input.keywords,
        updatedAt: nowISO(),
      });
      updated++;
    } else {
      createProduct(db, input);
      created++;
    }
  }
  logAudit(db, "producto", "importacion", `Importación CSV: ${created} productos creados, ${updated} actualizados${rows.length - valid.length ? `, ${rows.length - valid.length} filas con error omitidas` : ""}`);
  return { created, updated, skipped: rows.length - valid.length };
}

/** Catálogo actual en el formato de importación (sirve como plantilla). */
export function catalogCsvRows(db: Database) {
  return db.products.map((p) => {
    const bulk = [...p.presentations].filter((x) => x.factor > 1).sort((a, b) => b.factor - a.factor)[0];
    return [
      p.sku,
      p.name,
      p.brand,
      db.categories.find((c) => c.id === p.categoryId)?.name ?? "",
      p.size,
      p.baseUnit,
      p.price,
      p.cost,
      p.stock,
      p.minStock,
      bulk?.name ?? "",
      bulk?.factor ?? "",
      bulk?.discountPct ?? "",
      p.keywords.join(", "),
      p.active ? "si" : "no",
    ];
  });
}
