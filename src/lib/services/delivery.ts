/**
 * Zonas y días de reparto.
 * Regla: un pedido hecho antes de la hora límite del día anterior a un día de reparto
 * de su zona sale ese día; si no, en el siguiente día de reparto.
 */
import type { Database, DeliveryZone, ID } from "../domain/types.ts";
import { dayKey } from "../utils/format.ts";
import { norm, uid } from "../utils/id.ts";
import { logAudit } from "./audit.ts";

export const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
export const WEEKDAYS_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

export function zoneForCity(db: Database, city: string): DeliveryZone | undefined {
  const c = norm(city);
  return db.settings.delivery.zones.find((z) => z.cities.some((x) => norm(x) === c));
}

export function zoneForClient(db: Database, clientId: ID) {
  const client = db.clients.find((c) => c.id === clientId);
  return client ? zoneForCity(db, client.city) : undefined;
}

/**
 * Próxima fecha de entrega para un cliente a partir de `from`.
 * Devuelve la fecha (YYYY-MM-DD) y el límite para pedir, o undefined si su localidad no tiene zona.
 */
export function nextDelivery(db: Database, clientId: ID, from: Date = new Date()) {
  const zone = zoneForClient(db, clientId);
  if (!zone || !zone.days.length) return undefined;
  const cutoff = db.settings.delivery.cutoffHour;
  for (let i = 1; i <= 14; i++) {
    const d = new Date(from);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    if (!zone.days.includes(d.getDay())) continue;
    const limit = new Date(d);
    limit.setDate(limit.getDate() - 1);
    limit.setHours(cutoff, 0, 0, 0);
    if (from.getTime() < limit.getTime()) return { date: dayKey(d), deadline: limit.toISOString(), zone };
  }
  return undefined;
}

/** "viernes 6/12" a partir de YYYY-MM-DD. */
export function fmtDeliveryDay(ymd: string) {
  const d = new Date(`${ymd}T12:00:00`);
  return `${WEEKDAYS[d.getDay()].toLowerCase()} ${d.getDate()}/${d.getMonth() + 1}`;
}

export type ZoneInput = Pick<DeliveryZone, "name" | "cities" | "days">;

function validateZone(db: Database, z: ZoneInput, id?: ID) {
  if (!z.name.trim()) throw new Error("Ingresá un nombre para la zona");
  if (!z.cities.length) throw new Error("Agregá al menos una localidad");
  if (!z.days.length) throw new Error("Elegí al menos un día de reparto");
  for (const c of z.cities) {
    const other = db.settings.delivery.zones.find((x) => x.id !== id && x.cities.some((y) => norm(y) === norm(c)));
    if (other) throw new Error(`${c} ya está en la zona "${other.name}"`);
  }
}

export function saveZone(db: Database, z: ZoneInput, id?: ID) {
  const clean = { name: z.name.trim(), cities: [...new Set(z.cities.map((c) => c.trim()).filter(Boolean))], days: [...new Set(z.days)].sort() };
  validateZone(db, clean, id);
  const zones = db.settings.delivery.zones;
  if (id) {
    const cur = zones.find((x) => x.id === id);
    if (!cur) throw new Error("Zona inexistente");
    Object.assign(cur, clean);
  } else zones.push({ id: uid("zona"), ...clean });
  logAudit(db, "configuracion", id ? "modificacion" : "alta", `Zona de reparto ${clean.name}: ${clean.days.map((d) => WEEKDAYS_SHORT[d]).join(", ")} · ${clean.cities.join(", ")}`);
}

export function deleteZone(db: Database, id: ID) {
  const z = db.settings.delivery.zones.find((x) => x.id === id);
  if (!z) throw new Error("Zona inexistente");
  db.settings.delivery.zones = db.settings.delivery.zones.filter((x) => x.id !== id);
  logAudit(db, "configuracion", "baja", `Zona de reparto eliminada: ${z.name}`);
}

/** Localidades de clientes activos que no están en ninguna zona. */
export function citiesWithoutZone(db: Database) {
  const all = [...new Set(db.clients.filter((c) => c.active).map((c) => c.city.trim()).filter(Boolean))];
  return all.filter((c) => !zoneForCity(db, c)).sort();
}

/** Localidades de los clientes activos, con cuántos clientes hay en cada una y su zona. */
export function clientCities(db: Database) {
  const map = new Map<string, { city: string; clients: number }>();
  for (const c of db.clients) {
    const city = c.city.trim();
    if (!c.active || !city) continue;
    const k = norm(city);
    const cur = map.get(k);
    if (cur) cur.clients++;
    else map.set(k, { city, clients: 1 });
  }
  return [...map.values()].map((x) => ({ ...x, zone: zoneForCity(db, x.city) })).sort((a, b) => b.clients - a.clients || a.city.localeCompare(b.city, "es"));
}

/** Pasa una localidad a una zona (la saca de la que tuviera). Sin zona: zoneId vacío. */
export function assignCityToZone(db: Database, city: string, zoneId: ID | "") {
  const c = norm(city);
  for (const z of db.settings.delivery.zones) z.cities = z.cities.filter((x) => norm(x) !== c);
  if (!zoneId) return;
  const zone = db.settings.delivery.zones.find((z) => z.id === zoneId);
  if (!zone) throw new Error("Zona inexistente");
  zone.cities.push(city.trim());
  logAudit(db, "configuracion", "modificacion", `${city.trim()} pasa a la zona de reparto ${zone.name}`);
}

export const DEFAULT_DELIVERY = { zones: [] as DeliveryZone[], cutoffHour: 18 };

/** "jueves 5/12 a las 18 h" a partir del límite ISO. */
export function fmtDeadline(iso: string) {
  const d = new Date(iso);
  return `${WEEKDAYS[d.getDay()].toLowerCase()} ${d.getDate()}/${d.getMonth() + 1} a las ${d.getHours()} h`;
}

/** Pedido abierto cuya fecha de entrega ya pasó (hay que reprogramarlo o entregarlo). */
export function isDeliveryOverdue(o: { status: string; deliveryDate?: string }, today = dayKey(new Date())) {
  return !!o.deliveryDate && o.status !== "entregado" && o.status !== "cancelado" && o.deliveryDate < today;
}
