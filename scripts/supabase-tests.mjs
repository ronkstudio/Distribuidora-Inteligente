// Prueba el esquema de Supabase en un Postgres embebido (PGlite), imitando lo mínimo de Supabase
// (roles anon/authenticated, auth.uid() y auth.jwt()). Aplica todas las migraciones en orden.
// Uso: npm run test:db
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "supabase/migrations";
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  ok  ", msg); } else { fail++; console.log("  FAIL", msg); } };

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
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

  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
  try { await db.exec(readFileSync(join(dir, f), "utf8")); } catch (e) { console.log(`ERROR SQL en ${f}:`, e.message, e.where ?? ""); process.exit(1); }
  console.log(`Migración aplicada: ${f}`);
}

const A = "00000000-0000-0000-0000-00000000000a"; // dueño distribuidora 1
const B = "00000000-0000-0000-0000-00000000000b"; // dueño distribuidora 2
const C = "00000000-0000-0000-0000-00000000000c"; // comercio, compra a distribuidora 1
const D = "00000000-0000-0000-0000-00000000000d"; // usuario nuevo
const E = "00000000-0000-0000-0000-00000000000e"; // comercio que entra por enlace (sesión anónima)
const F = "00000000-0000-0000-0000-00000000000f"; // depósito de la distribuidora 1
const G = "00000000-0000-0000-0000-000000000001"; // chofer de la distribuidora 1
const EMAIL = { [A]: "a@uno.com", [B]: "b@dos.com", [C]: "c@kiosco.com", [D]: "d@nuevo.com", [F]: "f@uno.com", [G]: "g@uno.com" };
await db.exec(`insert into auth.users values ('${A}', false, 'a@uno.com'),('${B}', false, 'b@dos.com'),('${C}', false, 'c@kiosco.com'),
  ('${D}', false, 'd@nuevo.com'),('${E}', true, null),('${F}', false, 'f@uno.com'),('${G}', false, 'g@uno.com')`);

async function as(user, fn) {
  const claims = user ? JSON.stringify({ sub: user, is_anonymous: user === E, email: EMAIL[user] }) : "";
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false);
    select set_config('request.jwt.claims', '${claims}', false); set role ${user ? "authenticated" : "anon"};`);
  try { return await fn(); } catch (e) { if (process.env.V) console.log("    [err]", e.message); throw e; } finally { await db.exec("reset role"); }
}
async function errOf(user, sql, params) {
  try { await as(user, () => db.query(sql, params)); return ""; } catch (e) { return e.message; }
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

// --- Enlace propio del comercio (migración 2) ---
await as(A, () => db.query("update public.clients set active = true where id = 'k1' and company_id = $1", [co1]));
const token = "t".repeat(20) + "0123456789abcdef";
await as(A, () => db.query("update public.clients set portal_token = $2 where id = 'k2' and company_id = $1", [co1, token]));
ok(await fails(A, "update public.clients set portal_token = 'corto' where id = 'k1' and company_id = $1", [co1]), "rechaza enlaces cortos (adivinables)");
ok(await fails(E, "select * from public.portal_unirse('no-existe-no-existe-no-existe-no-existe')"), "enlace inexistente no da acceso");
ok(await fails(null, "select * from public.portal_unirse($1)", [token]), "sin sesión no se puede usar el enlace");
const joined = (await as(E, () => db.query("select * from public.portal_unirse($1)", [token]))).rows[0];
ok(joined?.client_id === "k2" && joined.company_id === co1, "el enlace habilita al comercio correcto");
await as(E, () => db.query("select * from public.portal_unirse($1)", [token]));
ok(true, "abrir el enlace dos veces no falla");
ok(await fails(E, "select public.portal_tienda($1, 'k1')", [co1]), "con el enlace de un comercio no se entra a otro");
ok(await fails(E, "select public.portal_tienda($1, 'k2')", [co2]), "ni a otra distribuidora");
ok(await fails(E, "select public.crear_distribuidora('Trucha','trucha')"), "una sesión anónima no puede crear distribuidoras");
ok(await fails(A, "insert into public.company_members (company_id, user_id, role) values ($1, $2, 'administracion')", [co1, E]), "una sesión anónima no puede sumarse a un equipo");
ok((await as(E, () => db.query("select count(*)::int n from public.orders"))).rows[0].n === 0, "el comercio no lee la tabla de pedidos");

const tienda = (await as(E, () => db.query("select public.portal_tienda($1, 'k2') t", [co1]))).rows[0].t;
const txt = JSON.stringify(tienda);
ok(!/"cost"|"unitCost"|"stock"|"reserved"|"creditLimit"|"notes"|"minStock"|"note"/.test(txt), "portal_tienda no expone costos, stock, notas ni límites");
ok(tienda.products.find((p) => p.id === "p1").price == 900, "portal_tienda: precio propio de la lista Especial");
ok(tienda.products.find((p) => p.id === "p2").availability === "sin_stock", "portal_tienda: disponibilidad sin cantidades");
ok(tienda.orders.length === 0 && tienda.client.name === "Almacén uno", "portal_tienda: solo los pedidos de ese comercio");
ok(tienda.settings.businessName === "Distribuidora Uno", "portal_tienda: datos de la distribuidora");
ok("address" in tienda.settings && "contactName" in tienda.settings && "hours" in tienda.settings, "portal_tienda: dirección, responsable y horario para la ficha de contacto");

const o3 = (await as(E, () => db.query(
  `select * from public.portal_crear_pedido($1, 'k2', '[{"product_id":"p1","presentation_id":"u","quantity":4}]', 'Tocar timbre', 'Av. Siempreviva 742', current_date + 2)`, [co1]))).rows[0];
const o3row = (await as(A, () => db.query("select number, delivery_address, delivery_date::text d, channel from public.orders where id = $1", [o3.order_id]))).rows[0];
ok(o3.number === 1003 && o3row.number === 1003, "numeración correlativa desde el portal");
ok(o3row.delivery_address === "Av. Siempreviva 742" && o3row.d && o3row.channel === "portal", "guarda dirección y fecha de entrega");

// El panel propone un número ya usado: la base le asigna el siguiente libre.
const panelNum = (await as(A, () => db.query(
  "insert into public.orders (id, company_id, number, client_id, channel, status, price_list_id) values ('px', $1, 1001, 'k1', 'telefono', 'confirmado', 'may') returning number", [co1]))).rows[0].number;
ok(panelNum === 1004, "número repetido del panel se corrige al siguiente libre");
await as(A, () => db.query("update public.companies set next_order_number = 5 where id = $1", [co1]));
const nn = (await as(A, () => db.query("select next_order_number n from public.companies where id = $1", [co1]))).rows[0].n;
ok(nn === 1005, "el próximo número nunca retrocede");
const t2 = (await as(E, () => db.query("select public.portal_tienda($1, 'k2') t", [co1]))).rows[0].t;
ok(t2.orders.length === 1 && t2.orders[0].items[0].unitPrice == 900, "el comercio ve su pedido con el precio de su lista");

// Borrar una lista ya usada en pedidos (sin clientes asignados) no queda bloqueado.
await as(A, () => db.query("update public.clients set price_list_id = 'may' where company_id = $1", [co1]));
await as(A, () => db.query("delete from public.price_lists where id = 'esp' and company_id = $1", [co1]));
ok((await as(A, () => db.query("select count(*)::int n from public.price_lists where company_id = $1", [co1]))).rows[0].n === 1, "se puede borrar una lista usada en pedidos viejos");

// --- Equipo e invitaciones (migración 3) ---
const q1 = async (user, sql, params) => (await as(user, () => db.query(sql, params))).rows[0];
const tokF = (await q1(A, "select public.invitar_miembro($1, ' F@uno.com ', 'deposito') t", [co1])).t;
const tokG = (await q1(A, "select public.invitar_miembro($1, 'g@uno.com', 'chofer') t", [co1])).t;
ok(tokF.length >= 32, "el dueño genera un enlace de invitación");
ok(await fails(F, "select public.invitar_miembro($1, 'x@x.com', 'dueno')", [co1]), "solo el dueño invita");
ok(await fails(B, "select public.invitar_miembro($1, 'x@x.com', 'dueno')", [co1]), "nadie invita a otra distribuidora");
const vi = await q1(null, "select * from public.ver_invitacion($1)", [tokF]);
ok(vi.company_name === "Distribuidora Uno" && vi.role === "deposito" && vi.vigente, "quien recibe el enlace ve a qué lo invitan, sin cuenta");
ok((await errOf(D, "select public.aceptar_invitacion($1)", [tokF])).includes("f@uno.com"), "la invitación es para un email: otro no la puede usar");
ok(await fails(E, "select public.aceptar_invitacion($1)", [tokF]), "una sesión anónima no acepta invitaciones");
ok((await q1(F, "select public.aceptar_invitacion($1) c", [tokF])).c === co1, "el invitado se suma al equipo");
await q1(G, "select public.aceptar_invitacion($1) c", [tokG]);
ok(await fails(D, "select public.aceptar_invitacion($1)", [tokG]), "una invitación usada no sirve de nuevo");
ok(await fails(A, "select public.invitar_miembro($1, 'f@uno.com', 'chofer')", [co1]), "no se invita a alguien que ya está");
const team = (await as(A, () => db.query("select * from public.equipo($1)", [co1]))).rows;
ok(team.length === 3 && team[0].role === "dueno" && team.some((m) => m.email === "f@uno.com" && m.role === "deposito"), "el equipo se lista con emails y roles");
ok(await fails(B, "select * from public.equipo($1)", [co1]), "otra distribuidora no ve el equipo");
ok((await as(F, () => db.query("select count(*)::int n from public.invitations"))).rows[0].n === 0, "solo el dueño ve las invitaciones");

// --- Permisos por rol ---
ok(await fails(A, "update public.company_members set role = 'administracion' where company_id = $1 and user_id = $2", [co1, A]), "el único dueño no se puede sacar el rol");
ok(await fails(A, "delete from public.company_members where company_id = $1 and user_id = $2", [co1, A]), "el único dueño no se puede ir");
ok(await fails(F, "update public.products set price = 1 where company_id = $1 and id = 'p1'", [co1]), "depósito no cambia precios");
const stk = await as(F, () => db.query("update public.products set stock = 40, reserved = 2 where company_id = $1 and id = 'p1'", [co1]));
ok(stk.affectedRows === 1, "depósito sí cambia el stock");
ok(await fails(F, "insert into public.clients (id, company_id, name, price_list_id) values ('kx', $1, 'X', 'may')", [co1]), "depósito no crea clientes");
ok((await as(F, () => db.query("update public.clients set name = 'X' where company_id = $1", [co1]))).affectedRows === 0, "depósito no edita clientes");
const oid = (await q1(A, "insert into public.orders (id, company_id, number, client_id, channel, status, price_list_id) values ('rol1', $1, 0, 'k1', 'telefono', 'confirmado', 'may') returning id", [co1])).id;
ok(!(await errOf(F, "update public.orders set status = 'en_preparacion' where company_id = $1 and id = $2", [co1, oid])), "depósito pasa pedidos a preparación");
ok(await fails(F, "update public.orders set status = 'cancelado' where company_id = $1 and id = $2", [co1, oid]), "depósito no cancela pedidos");
ok(await fails(F, "update public.orders set discount_pct = 50 where company_id = $1 and id = $2", [co1, oid]), "depósito no cambia descuentos");
ok(!(await errOf(G, "update public.orders set status = 'entregado', delivered_at = now() where company_id = $1 and id = $2", [co1, oid])), "el chofer marca entregado");
ok(!(await errOf(G, "insert into public.payments (company_id, client_id, amount, method) values ($1, 'k1', 100, 'efectivo')", [co1])), "el chofer registra cobros");
ok(await fails(F, "insert into public.payments (company_id, client_id, amount, method) values ($1, 'k1', 100, 'efectivo')", [co1]), "depósito no registra cobros");
ok((await as(G, () => db.query("update public.companies set settings = '{}' where id = $1", [co1]))).affectedRows === 0, "el chofer no cambia la configuración");

// --- guardar_cambios (migración 4) ---
const save = async (user, ops, known = null) => (await q1(user, "select public.guardar_cambios($1, $2::jsonb, $3) r", [co1, JSON.stringify(ops), known])).r;
const dv0 = (await q1(A, "select data_version from public.companies where id = $1", [co1])).data_version;
const r1 = await save(A, [
  { t: "categories", op: "insert", rows: [{ id: "bebidas", name: "Bebidas" }] },
  { t: "products", op: "insert", rows: [{ id: "p9", sku: "SKU9", name: "Agua", brand: "", category_id: "bebidas", description: "", size: "", base_unit: "unidad",
      presentations: [{ id: "u", name: "Unidad", factor: 1, discountPct: 0 }], price: 500, cost: 300, stock: 10, reserved: 0, min_stock: 2, active: true,
      image_url: null, keywords: ["agua", "mineral"], created_at: "2026-11-30T10:00:00.000Z", updated_at: "2026-11-30T10:00:00.000Z", company_id: co2 }] },
  { t: "orders", op: "insert", rows: [{ id: "g1", number: 1, client_id: "k1", channel: "telefono", status: "confirmado", discount_pct: 0, notes: "", stock_state: "none",
      price_list_id: "may", attachments: [], history: [], created_at: "2026-11-30T10:00:00.000Z", updated_at: "2026-11-30T10:00:00.000Z", delivery_date: "2026-12-02" }] },
  { t: "order_items", op: "insert", rows: [{ id: "gi1", order_id: "g1", position: 0, product_id: "p9", presentation_id: "u", quantity: 2, unit_price: 450, list_price: 450,
      unit_cost: 300, product_name: "Agua", presentation_name: "Unidad", factor: 1, sku: "SKU9" }] },
  { t: "audit_log", op: "insert", rows: [{ id: "au1", at: "2026-11-30T10:00:00.000Z", entity: "pedido", action: "alta", description: "x" }] },
], dv0);
const p9 = await q1(A, "select company_id, keywords, rev from public.products where id = 'p9'");
ok(p9.company_id === co1 && p9.keywords.join() === "agua,mineral" && r1.revs.products.p9 === 0, "guardar_cambios crea filas (siempre en la distribuidora propia)");
ok(r1.numbers.g1 > 1004 && r1.next_order_number === r1.numbers.g1 + 1, "guardar_cambios asigna el número de pedido y lo devuelve");
ok(Number(r1.data_version) === Number(dv0) + 1 && r1.others_changed === false, "guardar_cambios avisa el cambio al resto del equipo");
const r2 = await save(A, [{ t: "products", op: "update", rows: [{ id: "p9", price: 550, rev: 0 }] }]);
ok(r2.revs.products.p9 === 1 && Number((await q1(A, "select price from public.products where id = 'p9'")).price) === 550, "modificar sube la versión");
const conflict = await errOf(A, "select public.guardar_cambios($1, $2::jsonb)", [co1, JSON.stringify([
  { t: "categories", op: "insert", rows: [{ id: "zz", name: "No debería quedar" }] },
  { t: "products", op: "update", rows: [{ id: "p9", price: 999, rev: 0 }] },
])]);
ok(conflict.includes("conflicto"), "con una versión vieja se rechaza (no se pisa el cambio de otro)");
ok((await q1(A, "select count(*)::int n from public.categories where id = 'zz'")).n === 0 && Number((await q1(A, "select price from public.products where id = 'p9'")).price) === 550, "y no se guarda nada de esa acción (todo o nada)");
ok((await errOf(A, "select public.guardar_cambios($1, $2::jsonb)", [co1, JSON.stringify([{ t: "products", op: "delete", rows: [{ id: "p9", rev: 0 }] }])])).includes("conflicto"), "borrar algo que otro cambió también se frena");
ok((await errOf(F, "select public.guardar_cambios($1, $2::jsonb)", [co1, JSON.stringify([{ t: "clients", op: "insert", rows: [{ id: "kz", name: "Z", price_list_id: "may" }] }])])).includes("rol"), "guardar_cambios respeta el rol");
ok((await errOf(F, "select public.guardar_cambios($1, $2::jsonb)", [co1, JSON.stringify([{ t: "products", op: "update", rows: [{ id: "p9", price: 1, rev: 1 }] }])])).includes("stock"), "depósito tampoco cambia precios por guardar_cambios");
const r3 = await save(F, [{ t: "products", op: "update", rows: [{ id: "p9", stock: 8, rev: 1 }] }, { t: "inventory_movements", op: "insert", rows: [{ id: "mv1", at: "2026-11-30T10:00:00.000Z", product_id: "p9", type: "egreso", quantity: -2, stock_after: 8, reserved_after: 0 }] }]);
ok(r3.revs.products.p9 === 2, "depósito guarda stock y movimientos");
ok((await errOf(B, "select public.guardar_cambios($1, '[]'::jsonb)", [co1])).length > 0, "otra distribuidora no puede usar guardar_cambios sobre la 1");
const r4 = await save(A, [{ t: "companies", op: "update", rows: [{ settings: { businessName: "Distribuidora Uno SA" }, name: "Distribuidora Uno SA", rev: 0 }] }]);
ok(r4.revs.companies[co1] === 1, "guardar la configuración con versión");
ok((await errOf(A, "select public.guardar_cambios($1, $2::jsonb)", [co1, JSON.stringify([{ t: "companies", op: "update", rows: [{ settings: {}, name: "X", rev: 0 }] }])])).includes("conflicto"), "configuración vieja no pisa la nueva");
await as(E, () => db.query(`select * from public.portal_crear_pedido($1, 'k2', '[{"product_id":"p1","presentation_id":"u","quantity":1}]')`, [co1]));
const r5 = await save(A, [{ t: "audit_log", op: "insert", rows: [{ id: "au2", at: "2026-11-30T10:00:00.000Z", entity: "pedido", action: "x", description: "y" }] }], r4.data_version);
ok(r5.others_changed === true, "un pedido del portal en el medio se detecta (para recargar)");
await save(A, [
  { t: "orders", op: "update", rows: [{ id: "g1", status: "cancelado", rev: 0 }] },
  { t: "order_items", op: "delete", rows: [{ id: "gi1" }] },
  { t: "price_list_prices", op: "insert", rows: [{ price_list_id: "may", product_id: "p9", price: 400 }] },
  { t: "price_list_prices", op: "update", rows: [{ price_list_id: "may", product_id: "p9", price: 420 }] },
]);
ok(Number((await q1(A, "select price from public.price_list_prices where product_id = 'p9'")).price) === 420 && (await q1(A, "select count(*)::int n from public.order_items where order_id = 'g1'")).n === 0, "ítems y precios por lista se guardan y borran");
ok(!(await errOf(A, "insert into public.products (id, company_id, sku, name, category_id) values ('old', $1, 'OLD', 'Old', 'cat') on conflict (company_id, id) do update set name = excluded.name", [co1])), "el guardado anterior (upsert directo) sigue funcionando");
ok(!(await errOf(A, "select public.cortar_acceso_portal($1, 'k2', $2)", [co1, "n".repeat(40)])) && (await q1(A, "select count(*)::int n from public.client_members where company_id = $1 and client_id = 'k2'", [co1])).n === 0, "cortar el acceso de un comercio");
ok(await fails(F, "select public.cortar_acceso_portal($1, 'k1', $2)", [co1, "m".repeat(40)]), "depósito no corta accesos");

// Borrar una distribuidora entera no choca con "al menos un dueño".
await db.exec(`delete from public.companies where id = '${co2}'`);
ok((await db.query("select count(*)::int n from public.company_members where company_id = $1", [co2])).rows[0].n === 0, "se puede borrar una distribuidora entera");

// --- Archivos (migración 5) ---
const coA = (await db.query("select id from public.companies where slug = 'uno'")).rows[0].id;
const up = (user, bucket, name) => errOf(user, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, name]);
ok(!(await up(A, "productos", `${coA}/p1-abc.jpg`)), "administración sube fotos de sus productos");
ok(!!(await up(F, "productos", `${coA}/p1-def.jpg`)), "depósito no sube fotos de productos");
ok(!!(await up(B, "productos", `${coA}/p1-ghi.jpg`)), "nadie sube fotos a otra distribuidora");
ok(!!(await up(A, "productos", "no-es-un-uuid/x.jpg")), "una ruta mal formada se rechaza sin error de la base");
ok(!(await up(G, "adjuntos", `${coA}/remito.jpg`)), "el chofer adjunta la foto del remito");
ok((await as(B, () => db.query("select count(*)::int n from storage.objects where bucket_id = 'adjuntos'"))).rows[0].n === 0, "otra distribuidora no ve los adjuntos");
ok((await as(E, () => db.query("select count(*)::int n from storage.objects"))).rows[0].n === 0, "un comercio no ve los adjuntos");
ok((await as(F, () => db.query("delete from storage.objects where bucket_id = 'adjuntos'"))).affectedRows === 0, "depósito no borra adjuntos");


// --- Empezar de cero (migración 7) ---
{
  const co = (await db.query("select id from public.companies where slug = 'uno'")).rows[0].id;
  await db.query(`update public.companies set settings = settings || '{"email":"ventas@distribuidoracentral.demo.local","phone":"11 4000-1234","address":"Calle Real 1","dataVersion":3}'::jsonb where id = $1`, [co]);
  const before = (await db.query("select (select count(*)::int from public.orders where company_id = $1) o, (select count(*)::int from public.clients where company_id = $1) c, (select count(*)::int from public.company_members where company_id = $1) m, (select next_order_number from public.companies where id = $1) n", [co])).rows[0];
  ok(await fails(F, "select public.empezar_de_cero($1)", [co]), "depósito no puede borrar los datos");
  ok(await fails(B, "select public.empezar_de_cero($1)", [co]), "nadie de otra distribuidora puede borrarlos");
  ok(before.o > 0 && before.c > 0, `había datos para borrar (${before.o} pedidos, ${before.c} comercios)`);
  ok(!(await errOf(A, "select public.empezar_de_cero($1)", [co])), "el dueño empieza de cero");
  const after = (await db.query(`select
      (select count(*)::int from public.orders where company_id = $1) + (select count(*)::int from public.clients where company_id = $1)
    + (select count(*)::int from public.products where company_id = $1) + (select count(*)::int from public.payments where company_id = $1)
    + (select count(*)::int from public.inventory_movements where company_id = $1) + (select count(*)::int from public.categories where company_id = $1)
    + (select count(*)::int from public.client_members where company_id = $1) as resto,
      (select count(*)::int from public.price_lists where company_id = $1) listas,
      (select count(*)::int from public.audit_log where company_id = $1) hist,
      (select count(*)::int from public.company_members where company_id = $1) m,
      (select next_order_number from public.companies where id = $1) n,
      (select settings from public.companies where id = $1) s`, [co])).rows[0];
  ok(after.resto === 0, "no quedan pedidos, comercios, productos, cobros, movimientos ni accesos al portal");
  ok(after.listas === 1 && after.hist === 1, "queda la lista general y una sola línea de historial que lo cuenta");
  ok(after.m === before.m, "el equipo se conserva");
  ok(after.n >= before.n, "la numeración de pedidos no vuelve atrás");
  ok(after.s.email === "" && after.s.phone === "" && after.s.address === "Calle Real 1" && !("dataVersion" in after.s), "se vacían solo los datos de contacto de ejemplo");
}

// --- Panel de la plataforma (migración 8) ---
{
  const co = (await db.query("select id from public.companies where slug = 'uno'")).rows[0].id;
  await db.query("insert into private.platform_admins (user_id) values ($1)", [D]);
  const q1 = async (u, sql, params) => (await as(u, () => db.query(sql, params))).rows;
  ok((await q1(A, "select public.plataforma_soy_admin() v"))[0].v === false, "una distribuidora no es administradora de la plataforma");
  ok(await fails(A, "select * from public.plataforma_distribuidoras()"), "una distribuidora no ve la lista de distribuidoras");
  ok(await fails(A, "select public.plataforma_registrar_pago($1, 100, null, '2026-12', 'efectivo', '')", [co]), "ni registra pagos");
  ok(await fails(A, "select * from private.platform_payments"), "ni lee las tablas de la plataforma directamente");
  ok(await fails(null, "select * from public.plataforma_distribuidoras()"), "sin sesión, nada");
  ok((await q1(D, "select public.plataforma_soy_admin() v"))[0].v === true, "la administración de la plataforma se reconoce");
  let rows = await q1(D, "select * from public.plataforma_distribuidoras()");
  const r = rows.find((x) => x.company_id === co);
  ok(r && r.status === "prueba" && r.trial_until && r.members >= 1 && typeof r.orders === "number", "ve cada distribuidora con su uso y en prueba por defecto");
  ok(!rows.some((x) => "products_list" in x || "settings" in x), "solo números, no los datos de la distribuidora");
  ok((await q1(D, "select count(*)::int n from public.orders where company_id = $1", [co]))[0].n === 0, "no puede leer los pedidos de una distribuidora");
  ok(!(await errOf(D, "select public.plataforma_guardar_cuenta($1, 'activa', 15000, null, 'cliente desde diciembre')", [co])), "pasa una distribuidora a activa con su cuota");
  ok(await fails(D, "select public.plataforma_guardar_cuenta($1, 'regalada', 0, null, '')", [co]), "un estado inválido se rechaza");
  ok(await fails(D, "select public.plataforma_registrar_pago($1, 15000, null, '2026-13', 'efectivo', '')", [co]), "un período inválido se rechaza");
  const pid = (await q1(D, "select public.plataforma_registrar_pago($1, 15000, '2026-12-02', '2026-12', 'transferencia', 'dic') id", [co]))[0].id;
  ok(!!pid, "registra un pago");
  rows = await q1(D, "select * from public.plataforma_distribuidoras()");
  const r2 = rows.find((x) => x.company_id === co);
  ok(r2.status === "activa" && Number(r2.monthly_fee) === 15000 && Number(r2.paid_total) === 15000 && r2.last_period === "2026-12", "la lista muestra cuota, total pagado y último período");
  ok((await q1(D, "select * from public.plataforma_pagos($1)", [co])).length === 1, "lista los pagos de una distribuidora");
  ok(!(await errOf(D, "select public.plataforma_borrar_pago($1)", [pid])), "borra un pago mal cargado");
  ok((await q1(D, "select * from public.plataforma_pagos()")).length === 0, "y ya no aparece");
}

// --- Bloqueo por cuenta suspendida (migración 9) ---
{
  const co = (await db.query("select id from public.companies where slug = 'uno'")).rows[0].id;
  const q1 = async (u, sql, params) => (await as(u, () => db.query(sql, params))).rows;
  await db.query("insert into public.categories (company_id, id, name) values ($1, 'cat_b', 'Bebidas') on conflict do nothing", [co]);
  ok((await q1(A, "select public.estado_cuenta($1) s", [co]))[0].s === "activa", "el equipo ve el estado de su cuenta");
  ok((await q1(B, "select public.estado_cuenta($1) s", [co]))[0].s === null, "otra distribuidora no ve ese estado");
  const v0 = (await db.query("select data_version from public.companies where id = $1", [co])).rows[0].data_version;
  ok(!(await errOf(D, "select public.plataforma_guardar_cuenta($1, 'suspendida', 15000, null, 'no pagó')", [co])), "la plataforma la suspende");
  const v1 = (await db.query("select data_version from public.companies where id = $1", [co])).rows[0].data_version;
  ok(Number(v1) > Number(v0), "los paneles abiertos se enteran del cambio");
  ok((await q1(A, "select public.estado_cuenta($1) s", [co]))[0].s === "suspendida", "suspendida: el dueño ve el estado");
  ok((await q1(A, "select count(*)::int n from public.categories where company_id = $1", [co]))[0].n === 0, "suspendida: no lee sus datos");
  ok(await fails(A, "insert into public.categories (company_id, id, name) values ($1, 'cat_x', 'X')", [co]), "suspendida: no guarda");
  ok(await fails(A, "select public.guardar_cambios($1, $2::jsonb, null)", [co, JSON.stringify([{ t: "categories", op: "insert", rows: [{ id: "cat_z", name: "Z" }] }])]), "suspendida: guardar_cambios no escribe");
  ok((await q1(A, "select count(*)::int n from public.companies where id = $1", [co]))[0].n === 1, "suspendida: sigue viendo a qué distribuidora pertenece");
  ok((await q1(A, "select count(*)::int n from public.company_members where company_id = $1", [co]))[0].n >= 1, "suspendida: y su equipo");
  ok(!!(await errOf(A, "insert into storage.objects (bucket_id, name) values ('adjuntos', $1)", [`${co}/x.pdf`])), "suspendida: no sube archivos");
  ok((await q1(E, "select public.portal_disponible($1) v", [co]))[0].v === false, "suspendida: el portal avisa que no está disponible");
  ok(await fails(A, "select public.empezar_de_cero($1)", [co]), "suspendida: no puede borrar los datos");
  ok(!(await errOf(D, "select public.plataforma_guardar_cuenta($1, 'baja', 0, null, '')", [co])), "de baja");
  ok((await q1(A, "select count(*)::int n from public.categories where company_id = $1", [co]))[0].n === 0, "de baja: tampoco lee");
  ok(!(await errOf(D, "select public.plataforma_guardar_cuenta($1, 'activa', 15000, null, '')", [co])), "la plataforma la reactiva");
  ok((await q1(A, "select count(*)::int n from public.categories where company_id = $1", [co]))[0].n === 1, "reactivada: vuelve todo, no se perdió nada");
  ok(!(await errOf(A, "insert into public.categories (company_id, id, name) values ($1, 'cat_y', 'Y')", [co])), "reactivada: vuelve a guardar");
  ok((await q1(E, "select public.portal_disponible($1) v", [co]))[0].v === true, "reactivada: el portal vuelve a estar disponible");
}
console.log(`\n${pass} ok, ${fail} con error`);
process.exit(fail ? 1 : 0);
