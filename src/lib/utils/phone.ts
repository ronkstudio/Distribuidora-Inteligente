/**
 * Número para wa.me (formato internacional, solo dígitos), pensado para Argentina:
 *   "11 5555-0101"        -> "5491155550101"
 *   "011 15 5555-0101"    -> "5491155550101"
 *   "+54 9 11 5555-0101"  -> "5491155550101"
 *   "+54 11 5555-0101"    -> "5491155550101"
 * Devuelve "" si no parece un número usable.
 */
export function waNumber(raw: string): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("54")) {
    d = d.slice(2);
    if (d.startsWith("9")) d = d.slice(1);
  } else if (raw.trim().startsWith("+")) {
    // Otro país: se deja como vino.
    return d.length >= 8 ? d : "";
  }
  if (d.startsWith("0")) d = d.slice(1);
  // Prefijo de celular "15" después del código de área (2 a 4 dígitos): 11 15 5555-0101.
  if (d.length === 12) {
    for (const area of [2, 3, 4]) {
      if (d.slice(area, area + 2) === "15") {
        d = d.slice(0, area) + d.slice(area + 2);
        break;
      }
    }
  }
  return d.length === 10 ? `549${d}` : "";
}

/** Enlace a una conversación de WhatsApp con el texto ya escrito (lo envía la persona, no la app). */
export function waLink(raw: string, text: string): string {
  const n = waNumber(raw);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : "";
}

/** Enlace para llamar. */
export function telLink(raw: string): string {
  const d = (raw ?? "").replace(/[^\d+]/g, "");
  return d.replace(/\D/g, "").length >= 6 ? `tel:${d}` : "";
}
