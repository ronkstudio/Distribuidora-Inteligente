/**
 * Intérprete LOCAL de pedidos en texto, basado en reglas y en el catálogo.
 * No es inteligencia artificial: separa el mensaje en renglones, detecta
 * cantidades, presentaciones y medidas con expresiones regulares y busca
 * coincidencias de palabras contra nombre, marca y sinónimos de los productos.
 * Lo que no reconoce queda "pendiente de identificación" para el administrador.
 *
 * Punto de extensión futuro: reemplazar `parseOrderText` por un servicio
 * externo (p. ej. un modelo de lenguaje) que devuelva la misma estructura.
 */
import type { ID, Product } from "../domain/types.ts";
import { norm, uid } from "../utils/id.ts";
import type { DraftItem } from "./orders.ts";

const NUMBER_WORDS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100,
};

const BOX_WORDS = ["caja", "cajas", "pack", "packs", "bulto", "bultos", "fardo", "fardos", "display", "displays", "bolson", "bolsones"];
const UNIT_WORDS = ["unidad", "unidades", "u", "un.", "unid", "botella", "botellas", "paquete", "paquetes", "paq", "sachet", "sachets", "lata", "latas", "frasco", "frascos", "bolsa", "bolsas", "rollo", "rollos", "pote", "potes", "kilo"];

const STOP_WORDS = new Set([
  "hola", "buen", "buenas", "buenos", "dia", "dias", "tardes", "noches", "mandame", "mandar", "manda", "enviame", "envia", "traeme", "trae",
  "necesito", "quiero", "queria", "quisiera", "pasame", "agregame", "agrega", "sumame", "suma", "me", "te", "nos", "por", "favor", "porfa",
  "gracias", "saludos", "de", "del", "la", "las", "el", "los", "con", "para", "que", "q", "mas", "tambien", "y", "e", "a", "al", "x",
  "pedido", "pedirte", "semana", "esta", "este", "proxima", "si", "podes", "puede", "seria", "mismo", "lo", "otro", "otra",
]);

export interface ParsedLine extends DraftItem {
  raw: string;
  detectedSize?: string;
}

interface Size {
  value: number; // en ml o g
  dim: "vol" | "mass";
}

function parseSize(text: string): Size | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(ml|cc|cm3|l|lt|lts|litro|litros|kg|kgs|kilo|kilos|g|gr|grs|gramos)\b/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  const u = m[2];
  if (["ml", "cc", "cm3"].includes(u)) return { value: v, dim: "vol" };
  if (["l", "lt", "lts", "litro", "litros"].includes(u)) return { value: v * 1000, dim: "vol" };
  if (["kg", "kgs", "kilo", "kilos"].includes(u)) return { value: v * 1000, dim: "mass" };
  return { value: v, dim: "mass" };
}

/** "900 ml", "2,25 L", "1 kg", "500 g" del catálogo. */
function productSize(p: Product): Size | null {
  return parseSize(norm(p.size).replace(/(\d),(\d)/g, "$1.$2"));
}

const singular = (w: string) => (w.length > 4 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const tokenize = (s: string) =>
  norm(s)
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !/^\d/.test(w))
    .map(singular);

interface Indexed {
  product: Product;
  name: Set<string>;
  brand: Set<string>;
  extra: Set<string>;
  size: Size | null;
}

function indexCatalog(products: Product[], categoryName: (id: ID) => string): Indexed[] {
  return products
    .filter((p) => p.active)
    .map((p) => ({
      product: p,
      name: new Set(tokenize(p.name)),
      brand: new Set(tokenize(p.brand)),
      extra: new Set([...p.keywords.flatMap(tokenize), ...tokenize(categoryName(p.categoryId))]),
      size: productSize(p),
    }));
}

function splitSegments(text: string): string[] {
  const t = norm(text)
    .replace(/(\d),(\d)/g, "$1.$2") // coma decimal: 2,25 → 2.25
    .replace(/\r/g, "");
  return t
    .split(/\n|,|;|\s\+\s|\.\s|\s+y\s+(?=\d|un |una |dos |tres |cuatro |cinco |seis |media |caja|pack)|^\s*[-•*]\s*/gm)
    .map((s) => s.replace(/^[\s\-•*.]+|[\s.!?]+$/g, "").trim())
    .filter((s) => s.length > 0);
}

export function parseOrderText(text: string, products: Product[], categoryName: (id: ID) => string = () => ""): ParsedLine[] {
  const catalog = indexCatalog(products, categoryName);
  const lines: ParsedLine[] = [];

  for (const seg of splitSegments(text)) {
    let work = ` ${seg} `;
    // Medida
    const size = parseSize(work);
    let detectedSize: string | undefined;
    if (size) {
      const m = work.match(/(\d+(?:\.\d+)?)\s*(ml|cc|cm3|l|lt|lts|litro|litros|kg|kgs|kilo|kilos|g|gr|grs|gramos)\b/)!;
      detectedSize = m[0].trim();
      work = work.replace(m[0], " ");
    }
    // "x12" / "por 12" → caja con factor
    let factorHint: number | undefined;
    const fx = work.match(/\b(?:x|por)\s?(\d{1,3})\b(?!\s*(?:ml|l|kg|g))/);
    if (fx && /caja|pack|bulto|fardo/.test(work)) {
      factorHint = parseInt(fx[1], 10);
      work = work.replace(fx[0], " ");
    }
    // Cantidad
    let quantity: number | null = null;
    const media = work.match(/\bmedia docena\b/);
    if (media) {
      quantity = 6;
      work = work.replace(media[0], " ");
    }
    if (quantity === null && /\bdocena\b/.test(work)) {
      const dz = work.match(/\b(\d+|un|una|dos|tres)\s+docenas?\b/);
      quantity = dz ? (NUMBER_WORDS[dz[1]] ?? parseInt(dz[1], 10)) * 12 : 12;
      work = work.replace(dz ? dz[0] : "docena", " ");
    }
    if (quantity === null) {
      const n = work.match(/\b(\d+(?:\.\d+)?)\b/);
      if (n) {
        quantity = parseFloat(n[1]);
        work = work.replace(n[0], " ");
      }
    }
    if (quantity === null) {
      const words = work.trim().split(/\s+/);
      const w = words.find((x) => NUMBER_WORDS[x] !== undefined);
      if (w) {
        quantity = NUMBER_WORDS[w];
        work = work.replace(new RegExp(`\\b${w}\\b`), " ");
      }
    }
    // Presentación
    const words = work.trim().split(/\s+/);
    let hint: "box" | "unit" | undefined;
    let boxWord: string | undefined;
    for (const w of words) {
      if (BOX_WORDS.includes(w)) {
        hint = "box";
        boxWord = singular(w);
      } else if (!hint && UNIT_WORDS.includes(w)) hint = "unit";
    }
    const queryTokens = tokenize(words.filter((w) => !BOX_WORDS.includes(w) && !UNIT_WORDS.includes(w) && !STOP_WORDS.has(w)).join(" ")).filter((w) => !STOP_WORDS.has(w));

    if (queryTokens.length === 0 && quantity === null) continue; // saludo u otro texto sin pedido

    // Puntaje de coincidencia
    const scored = catalog
      .map((c) => {
        let score = 0;
        let hits = 0;
        for (const t of queryTokens) {
          if (c.name.has(t)) {
            score += 2;
            hits++;
          } else if (c.extra.has(t)) {
            score += 1.6;
            hits++;
          } else if (c.brand.has(t)) {
            score += 1.4;
            hits++;
          } else if ([...c.name, ...c.extra].some((n) => n.length > 4 && t.length > 4 && (n.startsWith(t) || t.startsWith(n)))) {
            score += 1;
            hits++;
          }
        }
        if (hits === 0) return { c, score: 0 };
        if (size && c.size && size.dim === c.size.dim) score += Math.abs(size.value - c.size.value) < 1 ? 2 : -1.2;
        return { c, score: score / Math.max(1, queryTokens.length * 0.6 + 0.4) };
      })
      .filter((x) => x.score > 0.9)
      .sort((a, b) => b.score - a.score);

    const base: ParsedLine = {
      key: uid("d"),
      raw: seg,
      productId: null,
      presentationId: null,
      quantity: quantity ?? 1,
      detectedSize,
      presentationHint: hint,
      matchStatus: "pendiente",
      candidates: scored.slice(0, 5).map((s) => s.c.product.id),
      note: quantity === null ? "Cantidad no indicada: se asumió 1" : undefined,
    };

    if (scored.length === 0 && quantity === null) continue; // texto sin cantidad ni producto reconocible
    if (scored.length === 0) {
      base.note = "No se encontró en el catálogo";
      lines.push(base);
      continue;
    }

    const best = scored[0];
    const second = scored[1];
    const ambiguous = !!second && second.score >= best.score * 0.88;
    const p = best.c.product;
    base.productId = p.id;
    base.matchStatus = ambiguous ? "revisar" : "identificado";
    if (ambiguous) base.note = `Coincide con varios productos (${scored.slice(0, 3).map((s) => s.c.product.name).join(", ")})`;

    // Elegir presentación sin confundir caja con unidad
    const unitPres = p.presentations.find((x) => x.factor === 1) ?? p.presentations[0];
    if (hint === "box") {
      const boxes = p.presentations.filter((x) => x.factor > 1);
      const pick =
        (factorHint && boxes.find((x) => x.factor === factorHint)) ||
        (boxWord && boxes.find((x) => norm(x.name).includes(boxWord!))) ||
        boxes[0];
      if (pick) base.presentationId = pick.id;
      else {
        base.presentationId = unitPres.id;
        base.matchStatus = "revisar";
        base.note = `El producto no tiene presentación "${boxWord ?? "caja"}"; se cargó por unidad`;
      }
    } else {
      base.presentationId = unitPres.id;
    }
    if (quantity === null && base.matchStatus === "identificado") base.matchStatus = "revisar";
    lines.push(base);
  }
  return lines;
}
