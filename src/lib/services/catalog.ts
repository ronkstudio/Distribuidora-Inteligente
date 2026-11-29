/** Altas, bajas y modificaciones de productos, categorías y clientes. */
import type { Category, Client, Database, ID, Presentation, Product } from "../domain/types.ts";
import { nowISO, norm, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";
import { applyMovement } from "./inventory.ts";
import { setBasePrice } from "./pricing.ts";

export type ProductInput = Omit<Product, "id" | "createdAt" | "updatedAt" | "reserved" | "stock"> & { stock?: number };

export function validateProduct(db: Database, p: ProductInput, id?: ID): Record<string, string> {
  const e: Record<string, string> = {};
  if (!p.name.trim()) e.name = "Ingresá el nombre";
  if (!p.sku.trim()) e.sku = "Ingresá el código";
  else if (db.products.some((x) => x.id !== id && norm(x.sku) === norm(p.sku))) e.sku = "Ya existe un producto con ese código";
  if (!db.categories.some((c) => c.id === p.categoryId)) e.categoryId = "Elegí una categoría";
  if (!(p.price >= 0) || !Number.isFinite(p.price)) e.price = "Precio inválido";
  if (!(p.cost >= 0) || !Number.isFinite(p.cost)) e.cost = "Costo inválido";
  if (!(p.minStock >= 0)) e.minStock = "Stock mínimo inválido";
  if (p.stock !== undefined && !(p.stock >= 0)) e.stock = "Stock inválido";
  if (!p.presentations.length) e.presentations = "Agregá al menos una presentación";
  if (!p.presentations.some((x) => x.factor === 1)) e.presentations = "Debe existir una presentación por unidad (equivalencia 1)";
  if (p.presentations.some((x) => !x.name.trim() || !(x.factor >= 1) || !Number.isInteger(x.factor))) e.presentations = "Cada presentación necesita nombre y una equivalencia entera ≥ 1";
  if (p.presentations.some((x) => x.discountPct < 0 || x.discountPct > 90)) e.presentations = "El descuento por presentación debe estar entre 0 y 90%";
  return e;
}

export function createProduct(db: Database, input: ProductInput): Product {
  const errs = validateProduct(db, input);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  const at = nowISO();
  const p: Product = {
    ...input,
    sku: input.sku.trim().toUpperCase(),
    name: input.name.trim(),
    id: uid("prd"),
    stock: 0,
    reserved: 0,
    createdAt: at,
    updatedAt: at,
  };
  delete (p as Partial<ProductInput>).stock;
  p.stock = 0;
  db.products.push(p);
  logAudit(db, "producto", "alta", `Producto creado: ${p.name} ${p.size} (${p.sku})`, p.id);
  if (input.stock && input.stock > 0) applyMovement(db, p.id, "ingreso", input.stock, { note: "Stock inicial" });
  return p;
}

export function updateProduct(db: Database, id: ID, input: ProductInput) {
  const p = db.products.find((x) => x.id === id);
  if (!p) throw new Error("Producto inexistente");
  const errs = validateProduct(db, input, id);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  // Las presentaciones usadas por pedidos abiertos no se pueden quitar.
  const removed = p.presentations.filter((x) => !input.presentations.some((y) => y.id === x.id));
  const inUse = removed.filter((r) => db.orders.some((o) => !["entregado", "cancelado"].includes(o.status) && o.items.some((i) => i.presentationId === r.id)));
  if (inUse.length) throw new Error(`La presentación "${inUse[0].name}" está en pedidos abiertos y no se puede quitar`);
  const changed: string[] = [];
  (["name", "sku", "brand", "categoryId", "description", "size", "baseUnit", "cost", "minStock", "active"] as const).forEach((k) => {
    if (p[k] !== input[k]) changed.push(k);
  });
  if (JSON.stringify(p.presentations) !== JSON.stringify(input.presentations)) changed.push("presentaciones");
  if (input.image !== p.image) changed.push("foto");
  if (input.price !== p.price) setBasePrice(db, id, input.price);
  Object.assign(p, {
    name: input.name.trim(),
    sku: input.sku.trim().toUpperCase(),
    brand: input.brand,
    categoryId: input.categoryId,
    description: input.description,
    size: input.size,
    baseUnit: input.baseUnit,
    presentations: input.presentations,
    cost: input.cost,
    minStock: input.minStock,
    active: input.active,
    image: input.image,
    keywords: input.keywords,
    updatedAt: nowISO(),
  });
  if (changed.length) logAudit(db, "producto", "modificacion", `Producto modificado: ${p.name} (${changed.join(", ")})`, p.id);
}

export function setProductActive(db: Database, id: ID, active: boolean) {
  const p = db.products.find((x) => x.id === id);
  if (!p) throw new Error("Producto inexistente");
  p.active = active;
  p.updatedAt = nowISO();
  logAudit(db, "producto", active ? "activacion" : "baja", `Producto ${active ? "reactivado" : "desactivado"}: ${p.name}`, id);
}

/** Elimina un producto solo si nunca se usó en pedidos (si no, debe desactivarse). */
export function deleteProduct(db: Database, id: ID) {
  const p = db.products.find((x) => x.id === id);
  if (!p) throw new Error("Producto inexistente");
  if (db.orders.some((o) => o.items.some((i) => i.productId === id))) throw new Error("El producto tiene pedidos asociados: desactivalo en lugar de eliminarlo");
  db.products = db.products.filter((x) => x.id !== id);
  db.priceLists.forEach((l) => delete l.prices[id]);
  logAudit(db, "producto", "baja", `Producto eliminado: ${p.name} (${p.sku})`, id);
}

export function newPresentation(name = "Unidad", factor = 1): Presentation {
  return { id: uid("pres"), name, factor, discountPct: 0 };
}

export function addCategory(db: Database, name: string): Category {
  const n = name.trim();
  if (!n) throw new Error("Ingresá un nombre");
  if (db.categories.some((c) => norm(c.name) === norm(n))) throw new Error("Esa categoría ya existe");
  const c = { id: uid("cat"), name: n };
  db.categories.push(c);
  logAudit(db, "configuracion", "alta", `Categoría creada: ${n}`, c.id);
  return c;
}

export function renameCategory(db: Database, id: ID, name: string) {
  const c = db.categories.find((x) => x.id === id);
  if (!c) throw new Error("Categoría inexistente");
  const n = name.trim();
  if (!n) throw new Error("Ingresá un nombre");
  if (db.categories.some((x) => x.id !== id && norm(x.name) === norm(n))) throw new Error("Esa categoría ya existe");
  logAudit(db, "configuracion", "modificacion", `Categoría renombrada: ${c.name} → ${n}`, id);
  c.name = n;
}

export function deleteCategory(db: Database, id: ID) {
  if (db.products.some((p) => p.categoryId === id)) throw new Error("La categoría tiene productos: reasignalos antes de eliminarla");
  const c = db.categories.find((x) => x.id === id);
  db.categories = db.categories.filter((x) => x.id !== id);
  logAudit(db, "configuracion", "baja", `Categoría eliminada: ${c?.name}`, id);
}

/* ---------------- Clientes ---------------- */
export type ClientInput = Omit<Client, "id" | "createdAt">;

const CUIT_RE = /^\d{2}-?\d{8}-?\d$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateClient(db: Database, c: ClientInput, id?: ID): Record<string, string> {
  const e: Record<string, string> = {};
  if (!c.name.trim()) e.name = "Ingresá el nombre comercial";
  else if (db.clients.some((x) => x.id !== id && norm(x.name) === norm(c.name))) e.name = "Ya existe un cliente con ese nombre";
  if (c.creditLimit !== undefined && (!Number.isFinite(c.creditLimit) || c.creditLimit < 0)) e.creditLimit = "Límite inválido";
  if (!c.contactName.trim()) e.contactName = "Ingresá el nombre del contacto";
  if (!c.phone.trim()) e.phone = "Ingresá un teléfono";
  else if (c.phone.replace(/\D/g, "").length < 8) e.phone = "Teléfono incompleto";
  if (c.email && !EMAIL_RE.test(c.email.trim())) e.email = "Email inválido";
  if (c.cuit && !CUIT_RE.test(c.cuit.trim())) e.cuit = "Formato: 20-12345678-9";
  if (!c.address.trim()) e.address = "Ingresá la dirección";
  if (!c.city.trim()) e.city = "Ingresá la localidad";
  if (!db.priceLists.some((l) => l.id === c.priceListId)) e.priceListId = "Elegí una lista de precios";
  return e;
}

export function createClient(db: Database, input: ClientInput): Client {
  const errs = validateClient(db, input);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  const c: Client = { ...input, name: input.name.trim(), id: uid("cli"), createdAt: nowISO() };
  db.clients.push(c);
  logAudit(db, "cliente", "alta", `Cliente dado de alta: ${c.name}`, c.id);
  return c;
}

export function updateClient(db: Database, id: ID, input: ClientInput) {
  const c = db.clients.find((x) => x.id === id);
  if (!c) throw new Error("Cliente inexistente");
  const errs = validateClient(db, input, id);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  if (c.priceListId !== input.priceListId) {
    const from = db.priceLists.find((l) => l.id === c.priceListId)?.name;
    const to = db.priceLists.find((l) => l.id === input.priceListId)?.name;
    logAudit(db, "precio", "asignacion", `${c.name}: lista de precios ${from} → ${to}`, id);
  }
  if (c.active !== input.active) logAudit(db, "cliente", input.active ? "alta" : "baja", `Cliente ${input.active ? "reactivado" : "dado de baja"}: ${c.name}`, id);
  Object.assign(c, input, { name: input.name.trim() });
  logAudit(db, "cliente", "modificacion", `Datos del cliente actualizados: ${c.name}`, id);
}

export function setClientPriceList(db: Database, clientId: ID, listId: ID) {
  const c = db.clients.find((x) => x.id === clientId);
  const l = db.priceLists.find((x) => x.id === listId);
  if (!c || !l) throw new Error("Cliente o lista inexistente");
  if (c.priceListId === listId) return;
  const from = db.priceLists.find((x) => x.id === c.priceListId)?.name;
  c.priceListId = listId;
  logAudit(db, "precio", "asignacion", `${c.name}: lista de precios ${from} → ${l.name}`, clientId);
}
