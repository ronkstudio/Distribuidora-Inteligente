/**
 * Horario de atención de la distribuidora, día por día (lunes a domingo).
 * Cada día está cerrado o abierto con uno o dos tramos (horario cortado: cierra
 * al mediodía y vuelve a abrir).
 */

export interface TimeRange {
  /** "HH:MM" */
  from: string;
  to: string;
}

export interface DaySchedule {
  open: boolean;
  ranges: TimeRange[];
}

/** 7 días, de lunes (0) a domingo (6). */
export type WeekSchedule = DaySchedule[];

export const WEEK_DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"] as const;
const SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

export function defaultSchedule(): WeekSchedule {
  return WEEK_DAYS.map((_, i) => (i < 5 ? { open: true, ranges: [{ from: "08:00", to: "17:00" }] } : i === 5 ? { open: true, ranges: [{ from: "08:00", to: "13:00" }] } : { open: false, ranges: [] }));
}

/** Acepta lo guardado (o nada) y devuelve siempre 7 días válidos. */
export function normalizeSchedule(s: unknown): WeekSchedule | null {
  if (!Array.isArray(s) || s.length !== 7) return null;
  return s.map((d) => {
    const ranges = Array.isArray(d?.ranges) ? d.ranges.filter((r: TimeRange) => /^\d{2}:\d{2}$/.test(r?.from) && /^\d{2}:\d{2}$/.test(r?.to)).slice(0, 2) : [];
    return { open: !!d?.open && ranges.length > 0, ranges };
  });
}

/** Errores por día ("" si está bien). */
export function scheduleErrors(s: WeekSchedule): string[] {
  return s.map((d) => {
    if (!d.open) return "";
    if (d.ranges.length === 0) return "Indicá el horario";
    for (const r of d.ranges) if (!(r.from < r.to)) return "La hora de cierre tiene que ser después de la de apertura";
    if (d.ranges.length === 2 && !(d.ranges[0].to < d.ranges[1].from)) return "El segundo horario tiene que empezar después de que termine el primero";
    return "";
  });
}

/** "08:00" → "8", "08:30" → "8:30" */
function hh(t: string) {
  const [h, m] = t.split(":");
  return m === "00" ? String(Number(h)) : `${Number(h)}:${m}`;
}

function dayText(d: DaySchedule) {
  if (!d.open || d.ranges.length === 0) return "cerrado";
  return d.ranges.map((r) => `${hh(r.from)} a ${hh(r.to)}`).join(" y ") + " h";
}

/**
 * Resumen para mostrar a los comercios, agrupando días seguidos iguales:
 * "Lun a vie 8 a 13 y 16 a 20 h · Sáb 9 a 13 h · Dom cerrado".
 */
export function scheduleSummary(s: WeekSchedule): string {
  const parts: string[] = [];
  let i = 0;
  while (i < 7) {
    const text = dayText(s[i]);
    let j = i;
    while (j + 1 < 7 && dayText(s[j + 1]) === text) j++;
    const days = i === j ? SHORT[i] : j === i + 1 ? `${SHORT[i]} y ${SHORT[j].toLowerCase()}` : `${SHORT[i]} a ${SHORT[j].toLowerCase()}`;
    parts.push(`${days} ${text}`);
    i = j + 1;
  }
  if (parts.length === 1 && parts[0].endsWith("cerrado")) return "";
  return parts.join(" · ");
}
