// Prueba el esquema de Supabase en un Postgres embebido (PGlite), imitando lo mínimo de Supabase
// (roles anon/authenticated y auth.uid()). Uso: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const sqlPath = process.argv[2];
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } };

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated;

  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
try { await db.exec(readFileSync(sqlPath, "utf8")); } catch (e) { console.log("ERROR SQL:", e.message, e.where ?? ""); process.exit(1); }
console.log("Esquema aplicado sin errores");

const A = "00000000-0000-0000-0000-00000000000a"; // dueño distribuidora 1
const B = "00000000-0000-0000-0000-00000000000b"; // dueño distribuidora 2
const C = "00000000-0000-0000-0000-00000000000c"; // comercio, compra a distribuidora 1
const D = "00000000-0000-0000-0000-00000000000d"; // usuario nuevo
await db.exec(`insert into auth.users values ('${A}'),('${B}'),('${C}'),('${D}')`);

async function as(user, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return await fn(); } catch (e) { if (process.env.V) console.log("    [err]", e.message); throw e; } finally { await db.exec("reset role"); }
}
async function fails(user, sql, params) {
  try { await as(user, () => db.query(sql, params)); return false; } catch { return true; }
}

// Cada dueño crea su distribuidora con la función pública.
const co1 = (await as(A, () => db.query("select public.crear_distribuidora('Distribuidora Uno','uno') as id"))).rows[0].id;
const co2 = (await as(B, () => db.query("select public.crear_distribuidora('Distribuidora Dos','dos') as id"))).rows[0].id;
ok(co1 && co2, "crear_distribuidora crea la empresa y deja dueño");

// Carga de datos por el propio equipo (pasa por RLS).
for (const [u, co, tag] of [[A, co1, "uno"], [B, co2, "dos"]]) {
  await as(u, () => db.exec(`
    insert into public.categories (id, company_id, name) values ('cat', '${co}', 'Almacén');
    insert into public.price_lists (id, company_id, name, adjustment_pct) values ('may', '${co}', 'Mayorista', -10), ('esp', '${co}', 'Especial', 0);
    insert into public.products (id, company_id, sku, name, category_id, price, cost, stock, presentations)
      values ('p1', '${co}', 'SKU1', 'Aceite ${tag}', 'cat', 1000, 700, 50,
              '[{"id":"u","name":"Unidad","factor":1,"discountPct":0},{"id":"c12","name":"Caja x12","factor":12,"discountPct":5}]'),
             ('p2', '${co}', 'SKU2', 'Yerba ${tag}', 'cat', 2000, 1500, 0, '[{"id":"u","name":"Unidad","factor":1,"discountPct":0}]');
    insert into public.price_list_prices (company_id, price_list_id, product_id, price) values ('${co}', 'esp', 'p1', 900);
    insert into public.clients (id, company_id, name, price_list_id) values ('k1', '${co}', 'Kiosco ${tag}', 'may'), ('k2', '${co}', 'Almacén ${tag}', 'esp');
  `));
}
ok(true, "cada equipo carga sus datos");

// --- Aislamiento entre distribuidoras ---
const seenA = (await as(A, () => db.query("select name from public.products"))).rows.map((r) => r.name);
ok(seenA.length === 2 && seenA.every((n) => n.endsWith("uno")), "A ve solo sus 2 productos");
const tablesA = ["companies", "clients", "price_lists", "categories", "company_members", "price_list_prices"];
for (const t of tablesA) {
  const r = await as(A, () => db.query(`select count(*)::int n from public.${t} where ${t === "companies" ? "id" : "company_id"} = $1`, [co2]));
  ok(r.rows[0].n === 0, `A no ve filas de la distribuidora 2 en ${t}`);
}
ok(await fails(A, "insert into public.products (company_id, sku, name, category_id) values ($1,'X','x','cat')", [co2]), "A no puede crear productos en la distribuidora 2");
const upd = await as(A, () => db.query("update public.products set price = 1 where company_id = $1", [co2]));
ok(upd.affectedRows === 0, "A no puede modificar precios de la distribuidora 2");
const del = await as(A, () => db.query("delete from public.clients where company_id = $1", [co2]));
ok(del.affectedRows === 0, "A no puede borrar clientes de la distribuidora 2");
ok(await fails(A, "update public.products set company_id = $1 where id = 'p1'", [co2]), "A no puede mover un producto a la distribuidora 2");
ok(await fails(A, "insert into public.company_members (company_id, user_id, role) values ($1, $2, 'dueno')", [co2, A]), "A no puede sumarse al equipo de la distribuidora 2");
ok(await fails(A, "select public.siguiente_numero_pedido($1)", [co2]), "A no puede pedir números de la distribuidora 2");
await as(A, () => db.query("insert into public.audit_log (company_id, entity, action, description) values ($1,'sistema','x','prueba')", [co1]));
ok((await as(A, () => db.query("update public.audit_log set description = 'x'"))).affectedRows === 0, "nadie edita la auditoría");

// --- Sin sesión ---
ok((await as(null, () => db.query("select count(*)::int n from public.products").catch(() => ({ rows: [{ n: 0 }] })))).rows[0].n === 0, "sin sesión no se ve nada");
ok(await fails(null, "select * from public.portal_catalogo($1, 'k1')", [co1]), "sin sesión no se puede usar el portal");

// --- Portal del comercio ---
await as(A, () => db.query("insert into public.client_members (company_id, client_id, user_id) values ($1, 'k1', $2)", [co1, C]));
const mis = (await as(C, () => db.query("select * from public.portal_mis_comercios()"))).rows;
ok(mis.length === 1 && mis[0].client_name === "Kiosco uno", "el comercio ve solo su comercio");
ok((await as(C, () => db.query("select count(*)::int n from public.products"))).rows[0].n === 0, "el comercio no lee la tabla de productos (ni costos ni stock)");
ok((await as(C, () => db.query("select count(*)::int n from public.clients"))).rows[0].n === 0, "el comercio no ve otros clientes");
const cat = (await as(C, () => db.query("select * from public.portal_catalogo($1, 'k1')", [co1]))).rows;
const p1 = cat.find((r) => r.product_id === "p1");
ok(cat.length === 2 && !("cost" in p1) && !("stock" in p1), "catálogo sin costo ni stock");
ok(p1.presentations[0].price == 900 && p1.presentations[1].price == 10260, "precios de su lista (mayorista -10 %, caja x12 con -5 %)");
ok(cat.find((r) => r.product_id === "p2").available === false, "sin stock se muestra como no disponible");
ok(await fails(C, "select * from public.portal_catalogo($1, 'k2')", [co1]), "el comercio no ve el catálogo de otro cliente");
ok(await fails(C, "select * from public.portal_catalogo($1, 'k1')", [co2]), "el comercio no ve otra distribuidora");

const ord = (await as(C, () => db.query(
  `select * from public.portal_crear_pedido($1, 'k1', '[{"product_id":"p1","presentation_id":"c12","quantity":2},{"product_id":"p2","presentation_id":"u","quantity":3}]', 'Dejar en la puerta')`, [co1]))).rows[0];
ok(ord.number === 1001, "pedido creado con número 1001");
const items = (await as(A, () => db.query("select unit_price, unit_cost from public.order_items where order_id = $1 order by position", [ord.order_id]))).rows;
ok(items[0].unit_price == 10260 && items[1].unit_price == 1800, "precios calculados en el servidor");
ok(await fails(C, `select * from public.portal_crear_pedido($1, 'k1', '[{"product_id":"p1","presentation_id":"u","quantity":-5}]')`, [co1]), "rechaza cantidades negativas");
ok(await fails(C, `select * from public.portal_crear_pedido($1, 'k1', '[{"product_id":"p1","presentation_id":"zzz","quantity":1}]')`, [co1]), "rechaza presentaciones inventadas");
ok(await fails(C, `select * from public.portal_crear_pedido($1, 'k1', '[{"product_id":"p1","presentation_id":"u","quantity":1}]')`, [co2]), "no puede pedirle a otra distribuidora");
const ordB = (await as(B, () => db.query("select count(*)::int n from public.orders"))).rows[0].n;
ok(ordB === 0, "la distribuidora 2 no ve el pedido de la 1");

const peds = (await as(C, () => db.query("select * from public.portal_pedidos($1, 'k1')", [co1]))).rows;
ok(peds.length === 1 && Number(peds[0].total) === 25920, "el comercio ve su pedido con el total");

await as(A, () => db.query("update public.orders set status = 'entregado' where id = $1", [ord.order_id]));
await as(A, () => db.query("insert into public.payments (company_id, client_id, amount, method) values ($1, 'k1', 5920, 'efectivo')", [co1]));
const saldo = (await as(C, () => db.query("select public.portal_saldo($1, 'k1') s", [co1]))).rows[0].s;
ok(Number(saldo) === 20000, "saldo = entregado − cobrado");
ok(await fails(C, "select public.portal_cancelar_pedido($1, 'k1', $2)", [co1, ord.order_id]), "no cancela un pedido ya entregado");
const ord2 = (await as(C, () => db.query(`select * from public.portal_crear_pedido($1, 'k1', '[{"product_id":"p1","presentation_id":"u","quantity":1}]')`, [co1]))).rows[0];
await as(C, () => db.query("select public.portal_cancelar_pedido($1, 'k1', $2)", [co1, ord2.order_id]));
const st = (await as(A, () => db.query("select status from public.orders where id = $1", [ord2.order_id]))).rows[0].status;
ok(st === "cancelado" && ord2.number === 1002, "cancela un pedido recién enviado");

// Desactivar el cliente le corta el acceso.
await as(A, () => db.query("update public.clients set active = false where id = 'k1' and company_id = $1", [co1]));
ok(await fails(C, "select * from public.portal_catalogo($1, 'k1')", [co1]), "cliente desactivado pierde el acceso");

// Usuario sin distribuidora no ve nada.
ok((await as(D, () => db.query("select count(*)::int n from public.companies"))).rows[0].n === 0, "usuario nuevo no ve ninguna distribuidora");

console.log(`\n${pass} ok, ${fail} con error`);
process.exit(fail ? 1 : 0);
