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
import { TABLES, dbFromRows, diffRows, emptyRows, rowsFromDb, settingsForCloud, type CompanyRow, type Row, type Rows, type Table } from "../src/lib/cloud/mapping.ts";
import { changeStatus, createOrder } from "../src/lib/services/orders.ts";
import { registerPayment } from "../src/lib/services/accounts.ts";
import { deleteProduct } from "../src/lib/services/catalog.ts";
import { setListPrice } from "../src/lib/services/pricing.ts";
import type { Database } from "../src/lib/domain/types.ts";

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
`);
const dir = "supabase/migrations";
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(join(dir, f), "utf8"));

const OWNER = "00000000-0000-0000-0000-0000000000aa";
await pg.exec(`insert into auth.users values ('${OWNER}', false)`);
await pg.exec(`select set_config('request.jwt.claim.sub', '${OWNER}', false); select set_config('request.jwt.claims', '{"sub":"${OWNER}"}', false); set role authenticated;`);

const companyId = (await pg.query<{ id: string }>("select public.crear_distribuidora('Distribuidora de Prueba', 'prueba') as id")).rows[0].id;

const PK: Record<Table, string[]> = Object.fromEntries(TABLES.map((t) => [t, t === "price_list_prices" ? ["company_id", "price_list_id", "product_id"] : ["company_id", "id"]])) as Record<Table, string[]>;

/** Lo mismo que hace el repositorio con supabase-js: upsert por clave primaria y delete por clave. */
async function apply(prev: Rows, next: Rows) {
  const diffs = diffRows(prev, next);
  for (const d of [...diffs].reverse()) {
    for (const key of d.deletes) {
      if (d.table === "price_list_prices") {
        const [l, p] = key.split("|");
        await pg.query(`delete from public.price_list_prices where company_id = $1 and price_list_id = $2 and product_id = $3`, [companyId, l, p]);
      } else await pg.query(`delete from public.${d.table} where company_id = $1 and id = $2`, [companyId, key]);
    }
  }
  for (const d of diffs) {
    if (!d.upserts.length) continue;
    const cols = Object.keys(d.upserts[0]);
    const set = cols.filter((c) => !PK[d.table].includes(c)).map((c) => `${c} = excluded.${c}`).join(", ");
    const conflict = d.table === "audit_log" ? "do nothing" : `do update set ${set}`;
    const rows = d.table === "orders" ? [...d.upserts].sort((a, b) => Number(a.number) - Number(b.number)) : d.upserts;
    await pg.query(
      `insert into public.${d.table} (${cols.join(",")}) select ${cols.join(",")} from jsonb_populate_recordset(null::public.${d.table}, $1::jsonb)
       on conflict (${PK[d.table].join(",")}) ${conflict}`,
      [JSON.stringify(rows)],
    );
  }
  return diffs;
}

/** Lee todo como lo devuelve la API (JSON). */
async function load(): Promise<{ company: CompanyRow; rows: Rows }> {
  const rows = emptyRows();
  for (const t of TABLES) rows[t] = (await pg.query<{ r: Row }>(`select to_jsonb(x) r from public.${t} x where company_id = $1`, [companyId])).rows.map((x) => x.r);
  const company = (await pg.query<{ r: CompanyRow }>(`select to_jsonb(c) r from public.companies c where id = $1`, [companyId])).rows[0].r;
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

console.log(failed ? `\n${failed} prueba(s) fallaron` : "\nTodas las pruebas de sincronización pasaron");
process.exit(failed ? 1 : 0);
