/**
 * Pruebas de la lógica de negocio (sin navegador).
 * Ejecutar: npm run test:domain
 */
import { createEmptyDatabase, createSeedDatabase } from "../src/lib/data/seed.ts";
import { available } from "../src/lib/services/inventory.ts";
import { cancelByClient, changeStatus, createOrder, repeatOrderDraft, updateOrderItems } from "../src/lib/services/orders.ts";
import { parseOrderText } from "../src/lib/services/parser.ts";
import { applyBulkPrices, orderTotals, priceForClient, roundPrice, setListPrice } from "../src/lib/services/pricing.ts";
import { checkItems, orderWarnings } from "../src/lib/services/validation.ts";
import { dashboardStats, reorderSignals } from "../src/lib/services/stats.ts";
import { bulkChangeStatus, bulkShortages, deliveryRoute, excludedOrders, isPreparable, orderSummaryText, pickingList, restockSuggestions } from "../src/lib/services/operations.ts";
import { toCSV } from "../src/lib/utils/csv.ts";
import { CLIENT_CSV_COLUMNS, applyClientImport, clientsCsvRows, planClientImport } from "../src/lib/services/clientImporter.ts";
import { assignCityToZone, clientCities, isDeliveryOverdue, nextDelivery, saveZone, zoneForCity } from "../src/lib/services/delivery.ts";
import { periodFromPreset, salesReport } from "../src/lib/services/reports.ts";
import { CSV_COLUMNS, applyImport, catalogCsvRows, parseNumber, planImport } from "../src/lib/services/importer.ts";
import { clientAccount, deletePayment, receivables, registerPayment } from "../src/lib/services/accounts.ts";
import { normalize, parseBackup } from "../src/lib/data/repository.ts";
import { dayKey, orderCode, plural, round2, unitPlural } from "../src/lib/utils/format.ts";
import { defaultSchedule, normalizeSchedule, scheduleErrors, scheduleSummary } from "../src/lib/services/schedule.ts";
import { waLink, waNumber } from "../src/lib/utils/phone.ts";

let failed = 0;
function ok(cond: unknown, msg: string) {
  if (cond) console.log("  ✔", msg);
  else {
    failed++;
    console.log("  ✘", msg);
  }
}

const db = createSeedDatabase();
console.log("Datos demo");
ok(db.clients.length >= 8, `${db.clients.length} clientes`);
ok(db.products.length >= 35, `${db.products.length} productos`);
ok(db.orders.length >= 12, `${db.orders.length} pedidos`);
ok(new Set(db.orders.map((o) => o.status)).size === 7, "pedidos en los 7 estados");
ok(db.products.every((p) => p.stock >= 0 && p.reserved >= 0 && p.reserved <= p.stock + 0.001), "stock y reservas coherentes");
ok(db.products.some((p) => available(p) <= 0) && db.products.some((p) => available(p) > 0 && available(p) <= p.minStock), "hay agotados y stock bajo");
const reservedOrders = db.orders.filter((o) => o.stockState === "reserved");
ok(reservedOrders.every((o) => ["en_preparacion", "listo"].includes(o.status)), "reservas solo en preparación/listo");
const stats = dashboardStats(db);
// Los pedidos "de hoy" del ejemplo se crean unas horas antes: de madrugada caen en el día anterior.
ok((stats.todayCount > 0 || new Date().getHours() < 12) && stats.days.filter((d) => d.pedidos > 0).length >= 5, `dashboard: ${stats.todayCount} pedidos hoy, actividad en 7 días`);

console.log("Prueba 3: inventario");
const aceite = db.products.find((p) => p.sku === "ALM-001")!;
const caja = aceite.presentations.find((p) => p.factor === 12)!;
const before = { stock: aceite.stock, reserved: aceite.reserved };
const o = createOrder(db, { clientId: "cli_kiosco24", channel: "telefono", items: [{ key: "a", productId: aceite.id, presentationId: caja.id, quantity: 2 }] });
changeStatus(db, o.id, "confirmado");
ok(aceite.reserved === before.reserved, "confirmar no reserva automáticamente");
changeStatus(db, o.id, "en_preparacion");
ok(aceite.reserved === before.reserved + 24 && o.stockState === "reserved", "en preparación reserva 24 unidades (2 cajas x12)");
updateOrderItems(db, o.id, [{ key: o.items[0].id, productId: aceite.id, presentationId: caja.id, quantity: 3 }]);
ok(aceite.reserved === before.reserved + 36, "editar cantidad re-sincroniza la reserva (36)");
changeStatus(db, o.id, "listo");
changeStatus(db, o.id, "entregado");
ok(aceite.stock === before.stock - 36 && aceite.reserved === before.reserved, "entregado descuenta 36 y libera reserva");
let threw = false;
try {
  changeStatus(db, o.id, "entregado");
} catch {
  threw = true;
}
ok(aceite.stock === before.stock - 36, "no descuenta dos veces");
void threw;
const o2 = createOrder(db, { clientId: "cli_kiosco24", channel: "telefono", items: [{ key: "a", productId: aceite.id, presentationId: caja.id, quantity: 1 }] });
changeStatus(db, o2.id, "confirmado");
changeStatus(db, o2.id, "en_preparacion");
const r = aceite.reserved;
changeStatus(db, o2.id, "cancelado");
ok(aceite.reserved === r - 12 && o2.stockState === "none", "cancelar libera la reserva");

console.log("Prueba 4: repetir pedido con precios vigentes");
const prev = db.orders.find((x) => x.clientId === "cli_donpedro" && x.status === "entregado")!;
const oldTotal = orderTotals(prev).total;
setListPrice(db, "pl_may", aceite.id, 2500);
const draft = repeatOrderDraft(db, prev.id);
const rep = createOrder(db, { clientId: "cli_donpedro", channel: "telefono", items: draft });
const repAceite = rep.items.find((i) => i.productId === aceite.id)!;
ok(repAceite.unitPrice === priceForClient(db, "cli_donpedro", aceite.id, repAceite.presentationId), `precio vigente aplicado (${repAceite.unitPrice})`);
ok(orderTotals(prev).total === oldTotal, "pedido anterior conserva su total");
ok(rep.items.length === prev.items.length && rep.items.every((i, k) => i.quantity === prev.items[k].quantity), "mismos productos y cantidades");

console.log("Prueba 5: intérprete de texto");
const msg = "Hola, mandame 5 aceites de 900 ml, 2 cajas de fideos, 10 paquetes de yerba y 3 lavandinas de 2 litros. Gracias.";
const lines = parseOrderText(msg, db.products, (id) => db.categories.find((c) => c.id === id)?.name ?? "");
for (const l of lines) console.log(`     · "${l.raw}" → ${l.quantity} × ${db.products.find((p) => p.id === l.productId)?.name ?? "?"} [${l.matchStatus}] ${l.note ?? ""}`);
ok(lines.length === 4, "4 renglones detectados");
ok(lines[0].productId === aceite.id && lines[0].quantity === 5 && lines[0].matchStatus === "identificado", "aceite 900 ml ×5 identificado");
const fid = lines[1];
ok(fid.quantity === 2 && db.products.find((p) => p.id === fid.productId)?.presentations.find((x) => x.id === fid.presentationId)!.factor === 20, "fideos: 2 cajas (no unidades)");
ok(lines[3].productId === "prd_lim001" && lines[3].quantity === 3, "lavandina 2 L ×3");
const gaseosa = parseOrderText("2 packs de coca 2,25 y una caja de algo raro xyz", db.products);
ok(gaseosa[0].productId === "prd_beb001" && gaseosa[0].quantity === 2, "coma decimal 2,25 no rompe el renglón");
ok(gaseosa[1].matchStatus === "pendiente", "producto desconocido queda pendiente");

console.log("Prueba 6: listas de precios");
const histOrder = db.orders.find((x) => x.clientId === "cli_laesquina" && x.items.some((i) => i.productId === "prd_beb001"))!;
const histPrice = histOrder.items.find((i) => i.productId === "prd_beb001")!.unitPrice;
setListPrice(db, "pl_esp", "prd_beb001", 2999);
ok(histOrder.items.find((i) => i.productId === "prd_beb001")!.unitPrice === histPrice, "histórico intacto");
const nuevo = createOrder(db, { clientId: "cli_laesquina", channel: "email", items: [{ key: "x", productId: "prd_beb001", presentationId: "pres_beb001_0", quantity: 1 }] });
ok(nuevo.items[0].unitPrice === 2999, "nuevo pedido usa 2999");

console.log("Reglas de validación");
const ws = checkItems(db, "cli_donpedro", [
  { productId: aceite.id, presentationId: caja.id, quantity: 20 },
  { productId: "prd_alm008", presentationId: "pres_alm008_0", quantity: 5 },
  { productId: aceite.id, presentationId: caja.id, quantity: 1 },
  { productId: "prd_alm003", presentationId: "pres_alm003_0", quantity: 0 },
  { productId: null, presentationId: null, quantity: 1 },
]);
const codes = new Set(ws.map((w) => w.code));
for (const c of ["cantidad_inusual", "agotado", "duplicado", "cantidad_cero", "sin_identificar", "stock_insuficiente"]) ok(codes.has(c as never), `regla: ${c}`);

console.log("Operaciones en lote, preparación, reparto y reposición");
{
  const d2 = createSeedDatabase();
  const p = d2.products.find((x) => x.sku === "ALM-001")!;
  const unit = p.presentations.find((x) => x.factor === 1)!;
  const box = p.presentations.find((x) => x.factor === 12)!;
  const a = createOrder(d2, { clientId: "cli_kiosco24", channel: "telefono", status: "confirmado", items: [{ key: "a", productId: p.id, presentationId: box.id, quantity: 1 }] });
  const b = createOrder(d2, { clientId: "cli_donpedro", channel: "telefono", status: "confirmado", items: [{ key: "b", productId: p.id, presentationId: unit.id, quantity: 5 }] });
  const delivered = d2.orders.find((x) => x.status === "entregado")!;
  const s0 = { stock: p.stock, reserved: p.reserved };

  const unreviewed = d2.orders.find((x) => x.status === "pendiente_revision")!;
  const pick = pickingList(d2, [a.id, b.id, delivered.id, unreviewed.id]);
  const row = pick.rows.find((r) => r.productId === p.id)!;
  ok(pick.orders.length === 2, "preparación excluye entregados y pedidos sin revisar");
  ok(excludedOrders(d2, [a.id, delivered.id, unreviewed.id]).length === 2, "se informan los pedidos excluidos");

  // Faltantes del conjunto: 2 pedidos que juntos superan el disponible, sin redondear a cero.
  const avail0 = p.stock - p.reserved;
  const big = createOrder(d2, { clientId: "cli_kiosco24", channel: "telefono", status: "confirmado", items: [{ key: "c", productId: p.id, presentationId: unit.id, quantity: avail0 - 10 }] });
  const big2 = createOrder(d2, { clientId: "cli_donpedro", channel: "telefono", status: "confirmado", items: [{ key: "d", productId: p.id, presentationId: unit.id, quantity: 20 }] });
  const sh = bulkShortages(d2, [big, big2], "en_preparacion");
  ok(sh.length === 1 && sh[0].required === avail0 + 10 && sh[0].available === avail0, "lote: detecta faltante del conjunto");
  ok(bulkShortages(d2, [big], "en_preparacion").length === 0, "lote: sin faltante si alcanza");
  d2.orders = d2.orders.filter((x) => x.id !== big.id && x.id !== big2.id);
  d2.settings.orders.nextOrderNumber -= 2;
  ok(row.totalUnits === 17 && row.byPresentation.length === 2, "preparación consolida 1 caja x12 + 5 unidades = 17");

  const r1 = bulkChangeStatus(d2, [a.id, b.id, delivered.id], "en_preparacion");
  ok(r1.applied.length === 2 && r1.skipped.length === 1, "lote: aplica 2 y omite el entregado sin abortar");
  ok(p.reserved === s0.reserved + 17, "lote: reserva el stock de ambos pedidos");
  bulkChangeStatus(d2, [a.id, b.id], "listo");
  const r3 = bulkChangeStatus(d2, [a.id, b.id], "entregado");
  ok(r3.applied.length === 2 && p.stock === s0.stock - 17 && p.reserved === s0.reserved, "lote: entrega descuenta una sola vez y libera la reserva");
  const r4 = bulkChangeStatus(d2, [a.id], "entregado");
  ok(r4.applied.length === 0 && p.stock === s0.stock - 17, "lote: repetir la entrega no descuenta de nuevo");

  const open = d2.orders.filter((x) => isPreparable(x)).map((x) => x.id);
  const route = deliveryRoute(d2, open);
  ok(route.reduce((n, g) => n + g.stops.length, 0) === open.length && route.every((g) => g.city), "reparto agrupa todas las paradas por localidad");

  const rs = restockSuggestions(d2);
  ok(rs.length > 0 && rs.every((r) => r.projected <= r.product.minStock && r.suggestedUnits > 0 && r.suggestedUnits % r.purchase.factor === 0), "reposición: solo bajo mínimo y en bultos enteros");
  ok(rs.every((r) => r.projected + r.suggestedUnits >= r.target), "reposición: lo sugerido alcanza el objetivo");
}
console.log("Actualización masiva de precios");
{
  const d3 = createSeedDatabase();
  const p = d3.products.find((x) => x.sku === "ALM-001")!;
  const hist = d3.orders.find((o) => o.items.some((i) => i.productId === p.id))!;
  const histPrice = hist.items.find((i) => i.productId === p.id)!.unitPrice;
  const r = applyBulkPrices(d3, { productIds: [p.id], pct: 8, roundTo: 10, includeListPrices: true, includeCost: false });
  ok(p.price === roundPrice(2650 * 1.08, 10) && p.price === 2860, "base: 2650 +8 % redondeado a $10 = 2860");
  ok(r.listChanges === 1 && d3.priceLists.find((l) => l.id === "pl_may")!.prices[p.id] === 2580, "precio propio de lista también actualizado");
  ok(hist.items.find((i) => i.productId === p.id)!.unitPrice === histPrice, "pedidos anteriores conservan su precio");
  let threw = false;
  try {
    applyBulkPrices(d3, { productIds: [p.id], pct: 0, roundTo: 0, includeListPrices: false, includeCost: false });
  } catch {
    threw = true;
  }
  ok(threw, "rechaza porcentaje cero");
}
{
  const d12 = createSeedDatabase();
  const p = d12.products.find((x) => x.sku === "ALM-003")!;
  const cost = p.cost;
  applyBulkPrices(d12, { productIds: [p.id], pct: 30, roundTo: 10, includeListPrices: true, includeCost: false, mode: "recargo" });
  ok(p.price === roundPrice(cost * 1.3, 10) && p.cost === cost, "modo costo + recargo: precio = costo + 30 % (el costo no cambia)");
  let threw = false;
  try { applyBulkPrices(d12, { productIds: [p.id], pct: -5, roundTo: 0, includeListPrices: false, includeCost: false, mode: "recargo" }); } catch { threw = true; }
  ok(threw, "el recargo sobre el costo no puede ser negativo");
}
console.log("Cobranza y cuenta corriente");
{
  const d4 = createSeedDatabase();
  ok(d4.payments.length > 0 && receivables(d4).total > 0, `seed con cobros y saldos (${receivables(d4).clients} clientes deben)`);
  const p = d4.products.find((x) => x.sku === "ALM-003")!;
  const pres = p.presentations[0];
  d4.clients.push({ ...d4.clients[1], id: "cli_test", name: "Cliente Test", creditLimit: 5000 });
  const mk = () => {
    const o = createOrder(d4, { clientId: "cli_test", channel: "telefono", status: "confirmado", items: [{ key: "t", productId: p.id, presentationId: pres.id, quantity: 2 }] });
    for (const s of ["en_preparacion", "listo", "entregado"] as const) changeStatus(d4, o.id, s);
    return o;
  };
  const o1 = mk();
  const o2 = mk();
  const t = orderTotals(o1).total;
  ok(!!o1.deliveredAt && clientAccount(d4, "cli_test").balance === 2 * t, "la deuda nace al entregar");
  registerPayment(d4, { clientId: "cli_test", amount: t * 1.5, method: "efectivo" });
  const acc = clientAccount(d4, "cli_test");
  const s1 = acc.orders.find((x) => x.order.id === o1.id)!;
  const s2 = acc.orders.find((x) => x.order.id === o2.id)!;
  ok(s1.state === "pagado" && s2.state === "parcial" && s2.due === round2(t / 2), "cobro imputado FIFO: primero lo más antiguo");
  ok(acc.balance === round2(t / 2), "saldo = entregado − cobrado");
  {
    // Cobro asociado a un pedido: se aplica a ese pedido aunque haya otro más antiguo impago.
    const o3 = mk();
    const before = clientAccount(d4, "cli_test").orders.find((x) => x.order.id === o2.id)!.due;
    registerPayment(d4, { clientId: "cli_test", amount: t, method: "transferencia", orderId: o3.id });
    const a2 = clientAccount(d4, "cli_test");
    ok(a2.orders.find((x) => x.order.id === o3.id)!.state === "pagado" && a2.orders.find((x) => x.order.id === o2.id)!.due === before, "cobro de un pedido se aplica a ese pedido");
  }
  let threw = false;
  try { registerPayment(d4, { clientId: "cli_test", amount: 0, method: "efectivo" }); } catch { threw = true; }
  ok(threw, "rechaza cobro de $0");
  const big = createOrder(d4, { clientId: "cli_test", channel: "telefono", items: [{ key: "b", productId: p.id, presentationId: pres.id, quantity: 10 }] });
  ok(orderWarnings(d4, big).some((w) => w.code === "limite_credito"), "avisa si supera el límite de crédito");
  const balBefore = clientAccount(d4, "cli_test").balance;
  const pay = d4.payments[0];
  deletePayment(d4, pay.id);
  ok(clientAccount(d4, "cli_test").balance === round2(balBefore + pay.amount), "anular un cobro restituye el saldo");
  const old = JSON.parse(JSON.stringify(createSeedDatabase()));
  delete old.payments;
  delete old.settings.delivery;
  const migrated = normalize(old);
  ok(Array.isArray(migrated.payments) && migrated.settings.delivery.zones.length > 0 && migrated.orders.length === old.orders.length, "datos guardados de la versión anterior se completan sin perderse (cobros y zonas)");
}
console.log("Clientes para contactar");
{
  const d5 = createSeedDatabase();
  const sig = reorderSignals(d5);
  ok(sig.some((s) => s.clientId === "cli_elsol" && s.kind === "atrasado"), "cliente semanal sin pedir hace 16 días: atrasado");
  ok(!sig.some((s) => s.clientId === "cli_donpedro"), "no avisa a quien tiene un pedido abierto");
}
console.log("Importación de productos (CSV)");
{
  const d6 = createSeedDatabase();
  ok(parseNumber("$ 1.234,56") === 1234.56 && parseNumber("1234.56") === 1234.56 && parseNumber("1.500") === 1500, "números en formato argentino y anglosajón");
  const before = d6.products.find((p) => p.sku === "ALM-001")!;
  const stock0 = before.stock;
  const csv = 'Código;Nombre;Categoría;Precio;Stock;Unidades por bulto\nALM-001;Aceite de girasol;Almacén;"2.990,00";999;12\nINF-001;Té negro;Infusiones;1450;120;20\nX-1;Sin categoría;;100;;\nINF-001;Repetido;Almacén;1;;';
  const plan = planImport(d6, csv);
  ok(plan.rows.map((r) => r.action).join(",") === "actualizar,crear,error,error", "plan: actualiza, crea y marca errores (sin categoría, código repetido)");
  const r = applyImport(d6, csv);
  ok(r.created === 1 && r.updated === 1 && r.skipped === 2, "aplica solo las filas válidas");
  ok(before.price === 2990 && before.stock === stock0, "actualiza el precio y no toca el stock existente");
  const nuevo = d6.products.find((p) => p.sku === "INF-001")!;
  ok(nuevo.stock === 120 && nuevo.presentations.some((p) => p.factor === 20) && d6.categories.some((c) => c.name === "Infusiones"), "producto nuevo con stock inicial, bulto y categoría creada");
  const round = planImport(d6, toCSV([...CSV_COLUMNS], catalogCsvRows(d6)).slice(1));
  ok(round.rows.length === d6.products.length && round.rows.every((x) => x.action === "actualizar" && x.changes.filter((c) => !c.startsWith("(")).length === 0), "exportar e importar sin cambios no modifica nada");
}
console.log("Reportes");
{
  const d7 = createSeedDatabase();
  const r = salesReport(d7, periodFromPreset("30d"));
  const sumProducts = r.products.reduce((s, p) => s + p.amount, 0);
  ok(r.orders > 0 && Math.abs(sumProducts - r.amount) < 1, "ventas por producto suman el total del período");
  ok(!r.estimatedCost && r.margin > 0 && r.margin < 1, `margen con costo congelado en cada ítem (${(r.margin * 100).toFixed(1)} %)`);
  const p = d7.products.find((x) => x.sku === "ALM-003")!;
  const o = createOrder(d7, { clientId: "cli_kiosco24", channel: "telefono", items: [{ key: "r", productId: p.id, presentationId: p.presentations[0].id, quantity: 1 }] });
  const costAtSale = o.items[0].unitCost;
  p.cost = p.cost * 2;
  ok(o.items[0].unitCost === costAtSale, "subir el costo después no cambia el margen de ventas pasadas");
  const unreviewed = d7.orders.filter((x) => x.status === "recibido" || x.status === "pendiente_revision").map((x) => x.id);
  ok(unreviewed.length > 0 && r.orders === d7.orders.filter((x) => ["confirmado", "en_preparacion", "listo", "entregado"].includes(x.status) && new Date(x.createdAt).getTime() >= periodFromPreset("30d").from.getTime()).length, "los pedidos sin revisar no cuentan como venta");
  ok(isDeliveryOverdue({ status: "confirmado", deliveryDate: "2020-01-01" }) && !isDeliveryOverdue({ status: "entregado", deliveryDate: "2020-01-01" }), "entrega vencida solo en pedidos abiertos");
}
console.log("Zonas y días de reparto");
{
  const d8 = createSeedDatabase();
  // Kiosco 24 está en Morón: reparto martes (2) y viernes (5), límite 18 h del día anterior.
  const mon17 = new Date(2026, 10, 30, 17, 0); // lunes 30/11 17:00
  const mon19 = new Date(2026, 10, 30, 19, 0); // lunes 30/11 19:00
  ok(nextDelivery(d8, "cli_kiosco24", mon17)?.date === "2026-12-01", "lunes 17 h: sale el martes");
  ok(nextDelivery(d8, "cli_kiosco24", mon19)?.date === "2026-12-04", "lunes 19 h (pasó el límite): sale el viernes");
  d8.clients.find((c) => c.id === "cli_kiosco24")!.city = "Tandil";
  ok(nextDelivery(d8, "cli_kiosco24", mon17) === undefined, "localidad sin zona: sin fecha sugerida");
  const o = createOrder(d8, { clientId: "cli_laesquina", channel: "email", items: [{ key: "z", productId: "prd_beb001", presentationId: "pres_beb001_0", quantity: 1 }] });
  ok(!!o.deliveryDate && [1, 4].includes(new Date(`${o.deliveryDate}T12:00:00`).getDay()), "pedido nuevo con fecha sugerida en un día de reparto de su zona");
  let threw = false;
  try {
    saveZone(d8, { name: "Duplicada", cities: ["Morón"], days: [3] });
  } catch {
    threw = true;
  }
  ok(threw, "una localidad no puede estar en dos zonas");
}
console.log("Respaldo y resumen");
{
  const d9 = createSeedDatabase();
  ok(parseBackup(JSON.stringify(d9)).orders.length === d9.orders.length, "un respaldo exportado se puede restaurar");
  let bad = 0;
  for (const t of ["no es json", "{\"a\":1}", JSON.stringify({ ...d9, schemaVersion: 99 }), JSON.stringify({ ...d9, orders: null })]) {
    try { parseBackup(t); } catch { bad++; }
  }
  ok(bad === 4, "rechaza archivos ajenos, corruptos o de otra versión");
  const txt = orderSummaryText(d9, d9.orders[0], { statusLabel: "Recibido" });
  ok(txt.includes(orderCode(d9.orders[0].number)) && txt.includes("Total") && d9.orders[0].items.every((i) => txt.includes(i.productName)), "resumen del pedido con código, ítems y total");
}
console.log("Cancelación desde el portal");
{
  const d10 = createSeedDatabase();
  const mine = d10.orders.find((o) => o.clientId === "cli_kiosco24" && o.status === "recibido")!;
  const other = d10.orders.find((o) => o.clientId !== "cli_kiosco24" && o.status === "recibido")!;
  const confirmed = d10.orders.find((o) => o.status === "confirmado")!;
  let e1 = false, e2 = false;
  try { cancelByClient(d10, "cli_kiosco24", other.id); } catch { e1 = true; }
  try { cancelByClient(d10, confirmed.clientId, confirmed.id); } catch { e2 = true; }
  ok(e1 && e2, "no puede cancelar pedidos de otro comercio ni ya confirmados");
  cancelByClient(d10, "cli_kiosco24", mine.id);
  ok(mine.status === "cancelado" && mine.history.some((h) => h.actor.startsWith("Portal")), "cancela su pedido sin confirmar y queda registrado");
}
console.log("Empezar de cero");
{
  const e = createEmptyDatabase({ businessName: "Mi Distribuidora", address: "", phone: "11 1111-1111", email: "", contactName: "Ana", whatsapp: "" });
  ok(e.products.length === 0 && e.clients.length === 0 && e.orders.length === 0 && e.settings.businessName === "Mi Distribuidora", "base vacía conserva los datos de la distribuidora");
  const r = applyImport(e, "Código;Nombre;Categoría;Precio\nA-1;Arroz;Almacén;1900\nB-1;Agua;Bebidas;900");
  ok(r.created === 2 && e.categories.length === 2, "en una base vacía se puede importar el catálogo directo");
}
console.log("Importación de clientes (CSV)");
{
  const d11 = createSeedDatabase();
  const csv = "Nombre;Teléfono;Dirección;Localidad;Lista;Límite\nKiosco 24;11 5555-0102;Belgrano 512;Morón;Mayorista;50000\nAlmacén Nuevo;11 4444-1234;Mitre 100;Haedo;;\nSin datos;;;;;\nKiosco Sol;11 4444-9999;Rivadavia 1;Morón;Inexistente;";
  ok(planClientImport(d11, csv).rows.map((r) => r.action).join(",") === "actualizar,crear,error,error", "plan de clientes: actualiza, crea y marca errores");
  const r = applyClientImport(d11, csv);
  const k = d11.clients.find((c) => c.id === "cli_kiosco24")!;
  ok(r.created === 1 && r.updated === 1 && k.priceListId === "pl_may" && k.creditLimit === 50000, "actualiza lista y límite del cliente existente");
  const rt = planClientImport(d11, toCSV([...CLIENT_CSV_COLUMNS], clientsCsvRows(d11)).slice(1));
  ok(rt.rows.every((x) => x.action === "actualizar" && x.changes.length === 0), "exportar e importar clientes sin cambios no modifica nada");
}
ok(toCSV(["a", "b"], [["x;y", 1.5]]) === '﻿a;b\r\n"x;y";1,5', "CSV con ; y coma decimal");

console.log("\nContacto desde el portal (WhatsApp)");
ok(waNumber("11 5555-0101") === "5491155550101", "número local con código de área");
ok(waNumber("011 15 5555-0101") === "5491155550101", "con 0 y 15");
ok(waNumber("+54 11 5555-0101") === "5491155550101", "con +54 sin 9");
ok(waNumber("351 15 555-0101") === "5493515550101", "código de área de 3 dígitos con 15");
ok(waNumber("123") === "" && waLink("", "hola") === "", "un número incompleto no arma enlace");
ok(waLink("11 5555-0101", "Hola, soy de X") === "https://wa.me/5491155550101?text=Hola%2C%20soy%20de%20X", "el texto va escrito, lo envía el comercio");

console.log("\nHorario de atención por día");
{
  const s = defaultSchedule();
  ok(scheduleSummary(s) === "Lun a vie 8 a 17 h · Sáb 8 a 13 h · Dom cerrado", "resumen agrupando días iguales");
  s[0].ranges = [{ from: "08:00", to: "13:00" }, { from: "16:30", to: "20:00" }];
  for (let i = 1; i < 5; i++) s[i] = structuredClone(s[0]);
  s[5] = { open: false, ranges: [] };
  ok(scheduleSummary(s) === "Lun a vie 8 a 13 y 16:30 a 20 h · Sáb y dom cerrado", "horario cortado y fin de semana cerrado");
  s[2] = { open: true, ranges: [{ from: "09:00", to: "12:00" }] };
  ok(scheduleSummary(s).startsWith("Lun y mar 8 a 13 y 16:30 a 20 h · Mié 9 a 12 h · Jue y vie"), "un día distinto corta el grupo");
  ok(scheduleErrors([{ open: true, ranges: [{ from: "13:00", to: "08:00" }] }, ...defaultSchedule().slice(1)])[0] !== "", "cierre antes de apertura es error");
  ok(scheduleErrors([{ open: true, ranges: [{ from: "08:00", to: "13:00" }, { from: "12:00", to: "18:00" }] }, ...defaultSchedule().slice(1)])[0] !== "", "tramos superpuestos es error");
  ok(scheduleSummary(Array.from({ length: 7 }, () => ({ open: false, ranges: [] }))) === "", "todo cerrado no muestra horario");
  ok(normalizeSchedule("lunes a viernes") === null && normalizeSchedule(defaultSchedule())?.length === 7, "lo guardado se valida al leer");
}

console.log("\nZonas: localidades de los clientes y asignación rápida");
{
  const d = createSeedDatabase();
  const cs = clientCities(d);
  ok(cs.length > 0 && cs.every((c) => c.clients >= 1) && cs[0].clients >= cs[cs.length - 1].clients, "lista las localidades de los clientes, con más clientes primero");
  const z0 = d.settings.delivery.zones[0];
  const z1 = d.settings.delivery.zones[1];
  const city = z0.cities[0];
  assignCityToZone(d, city, z1.id);
  ok(zoneForCity(d, city)?.id === z1.id && !z0.cities.includes(city), "pasar una localidad a otra zona la saca de la anterior");
  d.clients[0].city = "Villa Nueva Inventada";
  ok(clientCities(d).some((c) => c.city === "Villa Nueva Inventada" && !c.zone), "una localidad nueva aparece sin zona");
  assignCityToZone(d, "villa nueva inventada", z0.id);
  ok(zoneForCity(d, "Villa Nueva Inventada")?.id === z0.id, "y se asigna con un toque (sin importar mayúsculas)");
}

console.log("\nTextos: singular y plural, fecha local");
{
  ok(plural(1, "pedido") === "1 pedido" && plural(3, "pedido") === "3 pedidos" && plural(0, "producto") === "0 productos", "1 pedido, 3 pedidos");
  ok(plural(1, "entrega impaga", "entregas impagas") === "1 entrega impaga", "plural con forma propia");
  ok(unitPlural(1, "unidad") === "unidad" && unitPlural(72, "unidad") === "unidades" && unitPlural(260, "botella") === "botellas", "unidades de medida en plural");
  ok(unitPlural(3, "bidon") === "bidones", "consonante final: agrega es");
  ok(unitPlural(5, "lápiz") === "lápices" && unitPlural(2, "u.") === "u." && unitPlural(4, "kg neto") === "kg neto", "abreviaturas y frases quedan igual");
  const late = new Date(2026, 10, 30, 23, 30);
  ok(dayKey(late) === "2026-11-30", "a las 23:30 sigue siendo hoy (no la fecha UTC)");
}

console.log(failed ? `\n${failed} FALLAS` : "\nTodo OK");
process.exit(failed ? 1 : 0);
