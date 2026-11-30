/**
 * Prueba la sincronización app ↔ Supabase contra las migraciones reales (PGlite).
 * Sube los datos de ejemplo, aplica cambios con los servicios de la app, guarda solo
 * las diferencias y verifica que lo que vuelve de la base sea igual a lo que tiene la app.
 * Ejecutar: npm run test:cloud
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSeedDatabase } from "../src/lib/data/seed.ts";
import { TABLES, applySavedRevs, buildSaveOps, dbFromRows, diffRows, emptyRows, rowsFromDb, settingsForCloud, type CompanyRow, type Revs, type Row, type Rows, type SaveResult } from "../src/lib/cloud/mapping.ts";
import { changeStatus, createOrder } from "../src/lib/services/orders.ts";
import { registerPayment } from "../src/lib/services/accounts.ts";
import { deleteProduct } from "../src/lib/services/catalog.ts";
import { setListPrice } from "../src/lib/services/pricing.ts";
import type { Database } from "../src/lib/domain/types.ts";
import { normalize } from "../src/lib/data/repository.ts";

let failed = 0;
const ok = (cond: unknown, msg: string) => {
  if (cond) console.log("  ✔", msg);
  else {
    failed++;
    console.log("  ✘", msg);
  }
};

const pg = new PGlite();
await pg.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
  grant usage on schema public to anon, authenticated;

  -- Lo mínimo de Supabase Storage para probar las reglas de archivos.
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null, owner uuid default auth.uid());
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
`);
const dir = "supabase/migrations";
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(join(dir, f), "utf8"));

const OWNER = "00000000-0000-0000-0000-0000000000aa";
await pg.exec(`insert into auth.users values ('${OWNER}', false)`);
await pg.exec(`select set_config('request.jwt.claim.sub', '${OWNER}', false); select set_config('request.jwt.claims', '{"sub":"${OWNER}"}', false); set role authenticated;`);

const companyId = (await pg.query<{ id: string }>("select public.crear_distribuidora('Distribuidora de Prueba', 'prueba') as id")).rows[0].id;

/** Versiones conocidas y data_version, como las lleva el panel. */
let revs: Revs = {};
let known: number | null = null;

/** Lo mismo que hace el panel: un solo guardar_cambios con lo que cambió (todo o nada). */
async function apply(prev: Rows, next: Rows, useRevs = revs) {
  const ops = buildSaveOps(companyId, prev, next, seed.settings, seed.settings, useRevs);
  const r = (await pg.query<{ r: SaveResult }>("select public.guardar_cambios($1, $2::jsonb, $3) r", [companyId, JSON.stringify(ops), known])).rows[0].r;
  revs = applySavedRevs(useRevs, r);
  known = Number(r.data_version);
  return diffRows(prev, next);
}

/** Lee todo como lo devuelve la API (JSON). */
async function load(cid = companyId): Promise<{ company: CompanyRow; rows: Rows }> {
  const rows = emptyRows();
  for (const t of TABLES) rows[t] = (await pg.query<{ r: Row }>(`select to_jsonb(x) r from public.${t} x where company_id = $1`, [cid])).rows.map((x) => x.r);
  const company = (await pg.query<{ r: CompanyRow }>(`select to_jsonb(c) r from public.companies c where id = $1`, [cid])).rows[0].r;
  return { company, rows };
}

/** JSON con claves ordenadas: compara contenido, no el orden de las propiedades. */
const stable = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v;

const canon = (db: Database) => {
  const sortById = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(stable({
    settings: settingsForCloud(db.settings),
    categories: sortById(db.categories),
    products: sortById(db.products),
    priceLists: sortById(db.priceLists).map((l) => ({ ...l, prices: Object.fromEntries(Object.entries(l.prices).sort()) })),
    clients: sortById(db.clients),
    orders: sortById(db.orders),
    payments: sortById(db.payments),
    movements: sortById(db.movements),
    priceChanges: sortById(db.priceChanges),
    audit: sortById(db.audit),
  }));
};

console.log("\nMapeo puro");
const seed = createSeedDatabase();
const seedRows = rowsFromDb(seed, companyId);
const fakeCompany: CompanyRow = { id: companyId, name: "x", settings: settingsForCloud(seed.settings), next_order_number: seed.settings.orders.nextOrderNumber };
const round = dbFromRows(fakeCompany, seedRows, seed.settings);
ok(canon(round) === canon(seed), "Database → filas → Database no pierde datos");
ok(diffRows(seedRows, rowsFromDb(round, companyId)).length === 0, "sin cambios, no hay nada para guardar");
const ids = seedRows.order_items.map((r) => r.id);
ok(new Set(ids).size === ids.length, "los ítems de pedido tienen identificadores únicos");

console.log("\nSubida de los datos de ejemplo");
await pg.query("update public.companies set settings = $2 where id = $1", [companyId, JSON.stringify(settingsForCloud(seed.settings))]);
await apply(emptyRows(), seedRows);
let server = await load();
let cloud = dbFromRows(server.company, server.rows, seed.settings);
ok(canon(cloud) === canon(seed), `lo que vuelve de la base es igual (${seed.products.length} productos, ${seed.orders.length} pedidos, ${seed.payments.length} cobros)`);
ok(cloud.settings.orders.nextOrderNumber === seed.settings.orders.nextOrderNumber, `el próximo número de pedido coincide (${cloud.settings.orders.nextOrderNumber})`);

console.log("\nCambios hechos con la lógica de la app");
let snapshot = rowsFromDb(cloud, companyId);
const local = structuredClone(cloud);
const client = local.clients.find((c) => c.active)!;
const product = local.products.find((p) => p.active && p.stock > 50)!;
const order = createOrder(local, {
  clientId: client.id,
  channel: "telefono",
  status: "confirmado",
  items: [{ key: "a", productId: product.id, presentationId: product.presentations[0].id, quantity: 2 }],
  notes: "Prueba de sincronización",
  actor: "Administrador",
});
changeStatus(local, order.id, "en_preparacion");
changeStatus(local, order.id, "listo");
changeStatus(local, order.id, "entregado");
registerPayment(local, { clientId: client.id, amount: 100, method: "efectivo", orderId: order.id });
const list = local.priceLists[0];
setListPrice(local, list.id, product.id, 12345);
const unused = local.products.find((p) => !local.orders.some((o) => o.items.some((i) => i.productId === p.id)));
if (unused) deleteProduct(local, unused.id);
Object.assign(local.clients.find((c) => c.id === client.id)!, { creditLimit: 999999, portalToken: "x".repeat(40) });

const next = rowsFromDb(local, companyId);
const diffs = await apply(snapshot, next);
const touched = diffs.map((d) => `${d.table} ${d.upserts.length}↑${d.deletes.length ? ` ${d.deletes.length}✕` : ""}`).join(", ");
ok(!diffs.some((d) => d.table === "categories"), `solo se envía lo que cambió: ${touched}`);
server = await load();
cloud = dbFromRows(server.company, server.rows, seed.settings);
ok(canon(cloud) === canon(local), "después de guardar, la base y la app coinciden");
ok(cloud.orders.find((o) => o.id === order.id)?.status === "entregado", "el pedido quedó entregado en la base");
ok(!unused || !cloud.products.some((p) => p.id === unused.id), "el producto borrado ya no está");
ok(cloud.priceLists[0].prices[product.id] === 12345, "precio propio guardado en la lista");
snapshot = next;

console.log("\nEdición de un pedido existente");
const edited = structuredClone(local);
edited.orders.find((o) => o.id === order.id)!.notes = "Nota editada";
await apply(snapshot, rowsFromDb(edited, companyId));
server = await load();
const back = dbFromRows(server.company, server.rows, seed.settings).orders.find((o) => o.id === order.id)!;
ok(back.number === order.number && back.notes === "Nota editada", `editar no cambia el número (P-${back.number})`);

console.log("\nNúmero repetido (otro usuario cargó un pedido al mismo tiempo)");
const other = structuredClone(edited);
const dup = createOrder(other, { clientId: client.id, channel: "telefono", status: "confirmado", items: [{ key: "b", productId: product.id, presentationId: product.presentations[0].id, quantity: 1 }], notes: "", actor: "Administrador" });
const dup2 = createOrder(structuredClone(edited), { clientId: client.id, channel: "telefono", status: "confirmado", items: [{ key: "c", productId: product.id, presentationId: product.presentations[0].id, quantity: 1 }], notes: "", actor: "Administrador" });
ok(dup.number === dup2.number, `los dos usuarios proponen el mismo número (P-${dup.number})`);
await apply(rowsFromDb(edited, companyId), rowsFromDb(other, companyId));
const otherDb = structuredClone(edited);
otherDb.orders.unshift({ ...dup2, id: "ord_otro_usuario" });
await apply(rowsFromDb(edited, companyId), rowsFromDb(otherDb, companyId));
const nums = (await pg.query<{ number: number }>("select number from public.orders where company_id = $1 and id in ($2, 'ord_otro_usuario') order by number", [companyId, dup.id])).rows.map((r) => r.number);
ok(nums.length === 2 && nums[0] !== nums[1], `la base les asigna números distintos (${nums.join(" y ")})`);

console.log("\nDos personas editan lo mismo");
const base = rowsFromDb(otherDb, companyId);
const staleRevs = { ...revs };
const mine = structuredClone(otherDb);
mine.orders.find((o) => o.id === order.id)!.notes = "Cambio de la persona 1";
await apply(base, rowsFromDb(mine, companyId));
const theirs = structuredClone(otherDb);
theirs.orders.find((o) => o.id === order.id)!.notes = "Cambio de la persona 2";
theirs.categories.push({ id: "cat_nueva", name: "No debería quedar" });
let rejected = "";
try {
  await apply(base, rowsFromDb(theirs, companyId), staleRevs);
} catch (e) {
  rejected = (e as Error).message;
}
const notes = (await pg.query<{ notes: string }>("select notes from public.orders where company_id = $1 and id = $2", [companyId, order.id])).rows[0].notes;
const cat = (await pg.query<{ n: number }>("select count(*)::int n from public.categories where company_id = $1 and id = 'cat_nueva'", [companyId])).rows[0].n;
ok(rejected.includes("conflicto") && notes === "Cambio de la persona 1", "el segundo cambio se frena y no pisa al primero");
ok(cat === 0, "de la acción rechazada no se guarda nada (todo o nada)");


console.log("\nAdjuntos guardados en Storage (solo la ruta)");
const withFile = structuredClone(mine);
withFile.orders.find((o) => o.id === order.id)!.attachments.push({ id: "att_x", name: "remito.jpg", type: "image/jpeg", size: 1234, dataUrl: "", path: `${companyId}/att_x-remito.jpg`, addedAt: "2026-11-30T12:00:00.000Z" });
await apply(rowsFromDb(mine, companyId), rowsFromDb(withFile, companyId));
server = await load();
const reloaded = normalize(dbFromRows(server.company, server.rows, seed.settings));
const att = reloaded.orders.find((o) => o.id === order.id)!.attachments[0];
ok(att?.path === `${companyId}/att_x-remito.jpg` && att.dataUrl === "", "el adjunto vuelve con su ruta después de cargar y normalizar");
const rowOf = (d: Database) => JSON.stringify(stable(rowsFromDb(d, companyId).orders.find((r) => r.id === order.id)));
ok(rowOf(withFile) === rowOf(reloaded), "y el pedido no genera cambios fantasma al volver a guardar");

console.log("\nDepósito y chofer, con la lógica de la app");
const DEP = "00000000-0000-0000-0000-0000000000d1";
const CHO = "00000000-0000-0000-0000-0000000000c1";
async function actAs(uid: string) {
  await pg.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); select set_config('request.jwt.claims', '{"sub":"${uid}"}', false); set role authenticated;`);
}
await pg.exec(`reset role; insert into auth.users values ('${DEP}', false), ('${CHO}', false);
  insert into public.company_members (company_id, user_id, role) values ('${companyId}', '${DEP}', 'deposito'), ('${companyId}', '${CHO}', 'chofer');`);
await actAs(OWNER);
let cur = reloaded;
let curRows = rowsFromDb(cur, companyId);
const step = async (who: string, fn: (d: Database) => void) => {
  const next = structuredClone(cur);
  fn(next);
  await actAs(who);
  try {
    await apply(curRows, rowsFromDb(next, companyId));
    cur = next;
    curRows = rowsFromDb(next, companyId);
    return "";
  } catch (e) {
    return (e as Error).message;
  } finally {
    await actAs(OWNER);
  }
};
let roleOrder = "";
ok(!(await step(OWNER, (d) => {
  roleOrder = createOrder(d, { clientId: client.id, channel: "telefono", status: "confirmado", items: [{ key: "r", productId: product.id, presentationId: product.presentations[0].id, quantity: 3 }], notes: "", actor: "Administrador" }).id;
})), "administración carga un pedido confirmado");
ok(!(await step(DEP, (d) => changeStatus(d, roleOrder, "en_preparacion"))), "depósito lo pasa a preparación (con su reserva de stock)");
ok(!(await step(DEP, (d) => changeStatus(d, roleOrder, "listo"))), "depósito lo marca listo");
ok((await step(DEP, (d) => setListPrice(d, list.id, product.id, 1))).length > 0, "depósito no puede cambiar precios desde la app");
ok(!(await step(CHO, (d) => changeStatus(d, roleOrder, "entregado"))), "el chofer lo entrega (descuenta stock)");
ok(!(await step(CHO, (d) => void registerPayment(d, { clientId: client.id, amount: 50, method: "efectivo", orderId: roleOrder }))), "el chofer registra el cobro");
ok((await step(CHO, (d) => void (d.clients.find((c) => c.id === client.id)!.phone = "123"))).length > 0, "el chofer no edita clientes");
server = await load();
ok(canon(dbFromRows(server.company, server.rows, seed.settings)) === canon(cur), "lo guardado por cada rol coincide con lo que muestra la app");

console.log("\nDistribuidora nueva desde la pantalla de ingreso");
const co2 = (await pg.query<{ id: string }>("select public.crear_distribuidora('Distribuidora Nueva', 'nueva') as id")).rows[0].id;
const fresh = createSeedDatabase();
fresh.settings.businessName = "Distribuidora Nueva";
const ops = buildSaveOps(co2, emptyRows(), rowsFromDb(fresh, co2), null, fresh.settings, {});
ok(ops.some((o) => o.t === "companies"), "la configuración va en el mismo envío");
await pg.query("select public.guardar_cambios($1, $2::jsonb, null)", [co2, JSON.stringify(ops)]);
const s2 = await load(co2);
const db2 = dbFromRows(s2.company, s2.rows, createSeedDatabase().settings);
ok(canon(db2) === canon(fresh), `se sube todo en una sola llamada (${fresh.products.length} productos, ${fresh.orders.length} pedidos) y vuelve igual`);
ok(s2.company.name === "Distribuidora Nueva", "con el nombre elegido");

console.log(failed ? `\n${failed} prueba(s) fallaron` : "\nTodas las pruebas de sincronización pasaron");
process.exit(failed ? 1 : 0);
