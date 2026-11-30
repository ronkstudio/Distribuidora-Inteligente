/**
 * Traducción entre la base en memoria de la app (`Database`) y las tablas de Supabase.
 *
 * El panel sigue trabajando sobre un `Database` completo (los mismos servicios que la
 * demo). Para guardar, se convierte a filas por tabla y se envía solo la diferencia con
 * lo último guardado: altas y cambios como upsert, bajas como delete.
 *
 * Funciones puras: se prueban sin navegador (scripts/cloud-tests.ts).
 */
import { SCHEMA_VERSION } from "../domain/constants.ts";
import type { AuditEntry, Category, Client, Database, InventoryMovement, Order, OrderItem, Payment, PriceChange, PriceList, Product, Settings } from "../domain/types.ts";

export type Row = Record<string, unknown>;

/** Tablas que sincroniza el panel, en orden de dependencia (padres primero). */
export const TABLES = [
  "categories",
  "price_lists",
  "products",
  "price_list_prices",
  "clients",
  "orders",
  "order_items",
  "payments",
  "inventory_movements",
  "price_changes",
  "audit_log",
] as const;
export type Table = (typeof TABLES)[number];

/** Tablas donde solo se agrega (la base no permite editar ni borrar). */
export const APPEND_ONLY: ReadonlySet<Table> = new Set(["audit_log"]);

export type Rows = Record<Table, Row[]>;

/** Clave primaria de cada fila (sin company_id, que es igual para todas). */
export function rowKey(table: Table, r: Row): string {
  if (table === "price_list_prices") return `${r.price_list_id}|${r.product_id}`;
  return String(r.id);
}

const n = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));
const num = (v: unknown) => Number(v ?? 0);
const opt = <T,>(v: T | null | undefined) => (v === null ? undefined : v);
/** Fechas: siempre en ISO con "Z", así las comparaciones de texto de la app siguen funcionando. */
const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : undefined);
const nul = (v: unknown) => (v === undefined ? null : v);

/** Configuración que se guarda en companies.settings (el número de pedido vive en su propia columna). */
export function settingsForCloud(s: Settings): Settings {
  const { nextOrderNumber: _ignored, ...orders } = s.orders;
  return { ...s, orders: orders as Settings["orders"] };
}

/* ------------------------------ Database → filas ------------------------------ */

export function rowsFromDb(db: Database, companyId: string): Rows {
  const c = { company_id: companyId };
  const out = Object.fromEntries(TABLES.map((t) => [t, [] as Row[]])) as Rows;

  for (const x of db.categories) out.categories.push({ ...c, id: x.id, name: x.name });

  for (const l of db.priceLists) {
    out.price_lists.push({ ...c, id: l.id, name: l.name, kind: l.kind, description: l.description, adjustment_pct: l.adjustmentPct, created_at: l.createdAt });
    for (const [productId, price] of Object.entries(l.prices)) {
      out.price_list_prices.push({ ...c, price_list_id: l.id, product_id: productId, price });
    }
  }

  for (const p of db.products) {
    out.products.push({
      ...c,
      id: p.id,
      sku: p.sku,
      name: p.name,
      brand: p.brand,
      category_id: p.categoryId,
      description: p.description,
      size: p.size,
      base_unit: p.baseUnit,
      presentations: p.presentations,
      price: p.price,
      cost: p.cost,
      stock: p.stock,
      reserved: p.reserved,
      min_stock: p.minStock,
      active: p.active,
      image_url: nul(p.image),
      keywords: p.keywords,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
    });
  }

  for (const k of db.clients) {
    out.clients.push({
      ...c,
      id: k.id,
      name: k.name,
      legal_name: nul(k.legalName),
      cuit: nul(k.cuit),
      contact_name: k.contactName,
      phone: k.phone,
      email: nul(k.email),
      address: k.address,
      city: k.city,
      price_list_id: k.priceListId,
      active: k.active,
      notes: nul(k.notes),
      credit_limit: nul(k.creditLimit),
      portal_token: nul(k.portalToken),
      created_at: k.createdAt,
    });
  }

  for (const o of db.orders) {
    out.orders.push({
      ...c,
      id: o.id,
      number: o.number,
      client_id: o.clientId,
      channel: o.channel,
      status: o.status,
      discount_pct: o.discountPct,
      notes: o.notes,
      source_text: nul(o.sourceText),
      delivery_address: nul(o.deliveryAddress),
      delivery_date: nul(o.deliveryDate || undefined),
      stock_state: o.stockState,
      price_list_id: o.priceListId,
      attachments: o.attachments,
      history: o.history,
      delivered_at: nul(o.deliveredAt),
      created_at: o.createdAt,
      updated_at: o.updatedAt,
    });
    o.items.forEach((i, position) => {
      out.order_items.push({
        ...c,
        id: i.id,
        order_id: o.id,
        position,
        product_id: i.productId,
        presentation_id: i.presentationId,
        quantity: i.quantity,
        unit_price: i.unitPrice,
        list_price: i.listPrice,
        unit_cost: nul(i.unitCost),
        product_name: i.productName,
        presentation_name: i.presentationName,
        factor: i.factor,
        sku: i.sku,
      });
    });
  }

  for (const p of db.payments) {
    out.payments.push({ ...c, id: p.id, at: p.at, client_id: p.clientId, amount: p.amount, method: p.method, note: nul(p.note), order_id: nul(p.orderId) });
  }
  for (const m of db.movements) {
    out.inventory_movements.push({
      ...c,
      id: m.id,
      at: m.at,
      product_id: m.productId,
      type: m.type,
      quantity: m.quantity,
      stock_after: m.stockAfter,
      reserved_after: m.reservedAfter,
      order_id: nul(m.orderId),
      note: nul(m.note),
    });
  }
  for (const x of db.priceChanges) {
    out.price_changes.push({ ...c, id: x.id, at: x.at, product_id: x.productId, price_list_id: x.priceListId, old_price: x.oldPrice, new_price: x.newPrice, note: nul(x.note) });
  }
  for (const a of db.audit) {
    out.audit_log.push({ ...c, id: a.id, at: a.at, entity: a.entity, action: a.action, description: a.description, ref_id: nul(a.refId) });
  }
  return out;
}

/* ------------------------------ filas → Database ------------------------------ */

export interface CompanyRow {
  id: string;
  name: string;
  settings: Partial<Settings>;
  next_order_number: number;
}

const byDesc = <T,>(get: (x: T) => string) => (a: T, b: T) => (get(a) < get(b) ? 1 : get(a) > get(b) ? -1 : 0);

export function dbFromRows(company: CompanyRow, rows: Rows, fallbackSettings: Settings): Database {
  const s = company.settings ?? {};
  const settings: Settings = {
    ...fallbackSettings,
    ...s,
    businessName: s.businessName ?? company.name,
    display: { ...fallbackSettings.display, ...s.display },
    orders: { ...fallbackSettings.orders, ...s.orders, nextOrderNumber: Number(company.next_order_number) },
    delivery: s.delivery ?? { zones: [], cutoffHour: 18 },
  };

  const listPrices = new Map<string, Record<string, number>>();
  for (const r of rows.price_list_prices) {
    const m = listPrices.get(String(r.price_list_id)) ?? {};
    m[String(r.product_id)] = num(r.price);
    listPrices.set(String(r.price_list_id), m);
  }

  const categories: Category[] = rows.categories.map((r) => ({ id: String(r.id), name: String(r.name) })).sort((a, b) => a.name.localeCompare(b.name, "es"));

  const priceLists: PriceList[] = rows.price_lists
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      kind: r.kind as PriceList["kind"],
      description: String(r.description ?? ""),
      adjustmentPct: num(r.adjustment_pct),
      prices: listPrices.get(String(r.id)) ?? {},
      createdAt: iso(r.created_at)!,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const products: Product[] = rows.products
    .map((r) => ({
      id: String(r.id),
      sku: String(r.sku),
      name: String(r.name),
      brand: String(r.brand ?? ""),
      categoryId: String(r.category_id),
      description: String(r.description ?? ""),
      size: String(r.size ?? ""),
      baseUnit: String(r.base_unit ?? "unidad"),
      presentations: (r.presentations as Product["presentations"]).map((p) => ({ ...p, factor: Number(p.factor), discountPct: Number(p.discountPct ?? 0) })),
      price: num(r.price),
      cost: num(r.cost),
      stock: num(r.stock),
      reserved: num(r.reserved),
      minStock: num(r.min_stock),
      active: Boolean(r.active),
      image: opt(r.image_url as string | null),
      keywords: (r.keywords as string[]) ?? [],
      createdAt: iso(r.created_at)!,
      updatedAt: iso(r.updated_at)!,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name, "es"));

  const clients: Client[] = rows.clients
    .map((r) => ({
      id: String(r.id),
      name: String(r.name),
      legalName: opt(r.legal_name as string | null),
      cuit: opt(r.cuit as string | null),
      contactName: String(r.contact_name ?? ""),
      phone: String(r.phone ?? ""),
      email: opt(r.email as string | null),
      address: String(r.address ?? ""),
      city: String(r.city ?? ""),
      createdAt: iso(r.created_at)!,
      priceListId: String(r.price_list_id),
      active: Boolean(r.active),
      notes: opt(r.notes as string | null),
      creditLimit: n(r.credit_limit),
      portalToken: opt(r.portal_token as string | null),
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.name.localeCompare(b.name, "es"));

  const itemsByOrder = new Map<string, Row[]>();
  for (const r of rows.order_items) {
    const k = String(r.order_id);
    (itemsByOrder.get(k) ?? itemsByOrder.set(k, []).get(k)!).push(r);
  }
  const orders: Order[] = rows.orders
    .map((r) => orderFromRow(r, itemsByOrder.get(String(r.id)) ?? []))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.number - a.number));

  const payments: Payment[] = rows.payments
    .map((r) => ({
      id: String(r.id),
      at: iso(r.at)!,
      clientId: String(r.client_id),
      amount: num(r.amount),
      method: r.method as Payment["method"],
      note: opt(r.note as string | null),
      orderId: opt(r.order_id as string | null),
    }))
    .sort(byDesc((x) => x.at));

  const movements: InventoryMovement[] = rows.inventory_movements
    .map((r) => ({
      id: String(r.id),
      at: iso(r.at)!,
      productId: String(r.product_id),
      type: r.type as InventoryMovement["type"],
      quantity: num(r.quantity),
      stockAfter: num(r.stock_after),
      reservedAfter: num(r.reserved_after),
      orderId: opt(r.order_id as string | null),
      note: opt(r.note as string | null),
    }))
    .sort(byDesc((x) => x.at));

  const priceChanges: PriceChange[] = rows.price_changes
    .map((r) => ({
      id: String(r.id),
      at: iso(r.at)!,
      productId: String(r.product_id),
      priceListId: (r.price_list_id as string | null) ?? null,
      oldPrice: r.old_price === null || r.old_price === undefined ? null : num(r.old_price),
      newPrice: r.new_price === null || r.new_price === undefined ? null : num(r.new_price),
      note: opt(r.note as string | null),
    }))
    .sort(byDesc((x) => x.at));

  const audit: AuditEntry[] = rows.audit_log
    .map((r) => ({
      id: String(r.id),
      at: iso(r.at)!,
      entity: r.entity as AuditEntry["entity"],
      action: String(r.action),
      description: String(r.description),
      refId: opt(r.ref_id as string | null),
    }))
    .sort(byDesc((x) => x.at));

  return { schemaVersion: SCHEMA_VERSION, settings, categories, products, priceLists, priceChanges, clients, orders, movements, payments, audit };
}

export function orderFromRow(r: Row, items: Row[]): Order {
  return {
    id: String(r.id),
    number: Number(r.number),
    clientId: String(r.client_id),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    channel: r.channel as Order["channel"],
    status: r.status as Order["status"],
    items: items
      .slice()
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map(
        (i): OrderItem => ({
          id: String(i.id),
          productId: String(i.product_id),
          presentationId: String(i.presentation_id),
          quantity: num(i.quantity),
          unitPrice: num(i.unit_price),
          listPrice: num(i.list_price),
          unitCost: n(i.unit_cost),
          productName: String(i.product_name),
          presentationName: String(i.presentation_name),
          factor: num(i.factor),
          sku: String(i.sku),
        }),
      ),
    discountPct: num(r.discount_pct),
    notes: String(r.notes ?? ""),
    sourceText: opt(r.source_text as string | null),
    deliveryAddress: opt(r.delivery_address as string | null),
    deliveryDate: opt(r.delivery_date as string | null),
    attachments: (r.attachments as Order["attachments"]) ?? [],
    stockState: (r.stock_state as Order["stockState"]) ?? "none",
    priceListId: String(r.price_list_id),
    history: ((r.history as Order["history"]) ?? []).map((h) => ({ ...h, at: iso(h.at)! })),
    deliveredAt: iso(r.delivered_at),
  };
}

/* ------------------------------ diferencias ------------------------------ */

export interface Diff {
  table: Table;
  upserts: Row[];
  /** Claves (rowKey) a borrar. */
  deletes: string[];
}

/** Qué cambió entre dos fotos de filas. Las tablas de solo-agregar nunca borran. */
export function diffRows(prev: Rows, next: Rows): Diff[] {
  const out: Diff[] = [];
  for (const table of TABLES) {
    const before = new Map(prev[table].map((r) => [rowKey(table, r), JSON.stringify(r)]));
    const after = new Set<string>();
    const upserts: Row[] = [];
    for (const r of next[table]) {
      const k = rowKey(table, r);
      after.add(k);
      if (before.get(k) !== JSON.stringify(r)) upserts.push(r);
    }
    const deletes = APPEND_ONLY.has(table) ? [] : [...before.keys()].filter((k) => !after.has(k));
    if (upserts.length || deletes.length) out.push({ table, upserts, deletes });
  }
  return out;
}

export function emptyRows(): Rows {
  return Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Rows;
}

/* ------------------------------ guardado (guardar_cambios) ------------------------------ */

/** Tablas con versión por fila: al modificarlas o borrarlas se dice qué versión se tenía a la vista. */
export const VERSIONED: ReadonlySet<Table> = new Set(["categories", "price_lists", "products", "clients", "orders", "payments"]);
/** Historiales: solo se agregan. */
const HISTORY: ReadonlySet<Table> = new Set(["inventory_movements", "price_changes", "audit_log"]);

/** Versión conocida de cada fila: clave "tabla|id" (y "companies|<id>" para la configuración). */
export type Revs = Record<string, number>;

export function revsFromRows(rows: Partial<Record<Table, Row[]>>, company?: { id: string; rev?: number }): Revs {
  const out: Revs = {};
  for (const t of VERSIONED) for (const r of rows[t] ?? []) out[`${t}|${r.id}`] = Number(r.rev ?? 0);
  if (company) out[`companies|${company.id}`] = Number(company.rev ?? 0);
  return out;
}

export interface SaveOp {
  t: Table | "companies";
  op: "insert" | "update" | "delete";
  rows: Row[];
}

export interface SaveResult {
  revs: Record<string, Record<string, number>>;
  numbers: Record<string, number>;
  next_order_number: number;
  data_version: number;
  others_changed: boolean;
}

/**
 * Arma las operaciones de guardar_cambios a partir de dos fotos: bajas de hijos a padres,
 * después altas y cambios de padres a hijos. Las modificaciones y bajas llevan la versión
 * que se tenía a la vista, así la base rechaza si otra persona cambió lo mismo.
 */
export function buildSaveOps(companyId: string, prev: Rows, next: Rows, prevSettings: Settings | null, nextSettings: Settings, revs: Revs): SaveOp[] {
  const diffs = diffRows(prev, next);
  const ops: SaveOp[] = [];
  for (const d of [...diffs].reverse()) {
    if (!d.deletes.length) continue;
    const rows: Row[] = d.deletes.map((k) => {
      if (d.table === "price_list_prices") {
        const [price_list_id, product_id] = k.split("|");
        return { price_list_id, product_id };
      }
      return VERSIONED.has(d.table) ? { id: k, rev: revs[`${d.table}|${k}`] ?? 0 } : { id: k };
    });
    ops.push({ t: d.table, op: "delete", rows });
  }
  for (const d of diffs) {
    if (!d.upserts.length) continue;
    const before = new Set(prev[d.table].map((r) => rowKey(d.table, r)));
    const inserts: Row[] = [];
    const updates: Row[] = [];
    for (const r of d.upserts) {
      const k = rowKey(d.table, r);
      if (!before.has(k) || HISTORY.has(d.table)) inserts.push(r);
      else updates.push(VERSIONED.has(d.table) ? { ...r, rev: revs[`${d.table}|${k}`] ?? 0 } : r);
    }
    // Pedidos nuevos en orden de número: así la base respeta la numeración propuesta.
    if (d.table === "orders") inserts.sort((a, b) => Number(a.number) - Number(b.number));
    if (updates.length) ops.push({ t: d.table, op: "update", rows: updates });
    if (inserts.length) ops.push({ t: d.table, op: "insert", rows: inserts });
  }
  const s = JSON.stringify(settingsForCloud(nextSettings));
  if (!prevSettings || s !== JSON.stringify(settingsForCloud(prevSettings))) {
    ops.push({ t: "companies", op: "update", rows: [{ settings: JSON.parse(s), name: nextSettings.businessName, rev: revs[`companies|${companyId}`] ?? 0 }] });
  }
  return ops;
}

/** Incorpora las versiones nuevas que devolvió el servidor. */
export function applySavedRevs(revs: Revs, result: Pick<SaveResult, "revs">): Revs {
  const out = { ...revs };
  for (const [t, m] of Object.entries(result.revs ?? {})) for (const [id, rev] of Object.entries(m)) out[`${t}|${id}`] = Number(rev);
  return out;
}
