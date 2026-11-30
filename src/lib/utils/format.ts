const money2 = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/** Montos enteros sin decimales; con centavos, siempre 2 decimales (nunca "$ 84.531,6"). */
export const fmtMoney = (n: number) => {
  const v = round2(n);
  return Number.isInteger(v) ? money0.format(v) : money2.format(v);
};
export const fmtMoney0 = (n: number) => money0.format(Math.round(n));
export const fmtNum = (n: number) => num.format(n);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
export function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
}
export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
}
export function fmtRelative(iso: string, now = Date.now()) {
  const diff = (now - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "hace instantes";
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  const d = Math.floor(diff / 86400);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** Clave local YYYY-MM-DD (zona horaria del navegador). */
export function dayKey(d: Date | string) {
  const x = typeof d === "string" ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}

export const orderCode = (n: number) => `P-${String(n).padStart(5, "0")}`;

/** Fecha corta para listas: "29/11 11:17". */
export function fmtShort(iso: string) {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "1 pedido", "3 pedidos". El plural por defecto agrega "s". */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Plural de una unidad de medida: "unidad" → "unidades", "paquete" → "paquetes", "kilo" → "kilos". */
export function unitPlural(n: number, unit: string) {
  if (n === 1 || !unit || /\s|\.$/.test(unit)) return unit;
  return /[aeiouáéíóú]$/i.test(unit) ? `${unit}s` : /z$/i.test(unit) ? `${unit.slice(0, -1)}ces` : `${unit}es`;
}
