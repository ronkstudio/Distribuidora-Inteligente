/**
 * DATOS DE DEMOSTRACIÓN — "Distribuidora Central".
 * Marcas reales usadas solo como ejemplo; precios, stock, clientes y CUIT son ficticios.
 * Las fechas se generan relativas al momento de carga para que "hoy" y el
 * gráfico de 7 días siempre tengan actividad. Los pedidos se crean con los
 * mismos servicios que usa la app, así reservas y descuentos de stock son coherentes.
 */
import { DEMO_DATA_VERSION, SCHEMA_VERSION } from "../domain/constants.ts";
import type { Client, Database, DeliveryZone, OrderChannel, OrderStatus, PriceList, Product } from "../domain/types.ts";
import { registerPayment } from "../services/accounts.ts";
import { nextDelivery } from "../services/delivery.ts";
import { dayKey } from "../utils/format.ts";
import { logAudit } from "../services/audit.ts";
import { applyMovement } from "../services/inventory.ts";
import { changeStatus, createOrder } from "../services/orders.ts";
import { orderTotals } from "../services/pricing.ts";

const CATEGORIES = [
  ["cat_alm", "Almacén"],
  ["cat_beb", "Bebidas"],
  ["cat_lim", "Limpieza"],
  ["cat_per", "Perfumería"],
  ["cat_lac", "Lácteos"],
  ["cat_con", "Congelados"],
  ["cat_gal", "Galletitas"],
  ["cat_des", "Descartables"],
] as const;

type PresSpec = [name: string, factor: number, discountPct?: number];
type ProductSpec = [
  sku: string,
  name: string,
  brand: string,
  cat: string,
  size: string,
  baseUnit: string,
  price: number,
  cost: number,
  stock: number,
  min: number,
  pres: PresSpec[],
  keywords: string[],
  description: string,
];

const PRODUCTS: ProductSpec[] = [
  ["ALM-001", "Aceite de girasol", "Natura", "cat_alm", "900 ml", "botella", 2650, 2100, 260, 48, [["Unidad", 1], ["Caja x12", 12, 3]], ["aceite", "girasol"], "Aceite de girasol refinado."],
  ["ALM-002", "Aceite de girasol", "Cocinero", "cat_alm", "1,5 L", "botella", 3900, 3100, 96, 24, [["Unidad", 1], ["Caja x6", 6, 3]], ["aceite", "girasol"], "Aceite de girasol, botella grande."],
  ["ALM-003", "Fideos spaghetti", "Matarazzo", "cat_alm", "500 g", "paquete", 1450, 1050, 320, 60, [["Unidad", 1], ["Caja x20", 20, 4]], ["fideo", "spaghetti", "tallarin"], "Fideos secos de sémola."],
  ["ALM-004", "Fideos tirabuzón", "Lucchetti", "cat_alm", "500 g", "paquete", 1100, 800, 200, 60, [["Unidad", 1], ["Caja x20", 20, 4]], ["fideo", "tirabuzon"], "Fideos secos tirabuzón."],
  ["ALM-005", "Yerba mate", "Playadito", "cat_alm", "1 kg", "paquete", 5200, 4100, 170, 40, [["Unidad", 1], ["Bulto x10", 10, 3]], ["yerba", "mate"], "Yerba mate con palo."],
  ["ALM-006", "Yerba mate suave", "Taragüí", "cat_alm", "500 g", "paquete", 2600, 2000, 18, 30, [["Unidad", 1], ["Bulto x10", 10, 3]], ["yerba", "mate", "suave"], "Yerba mate suave."],
  ["ALM-007", "Arroz largo fino", "Gallo Oro", "cat_alm", "1 kg", "paquete", 1900, 1400, 220, 40, [["Unidad", 1], ["Caja x10", 10, 3]], ["arroz"], "Arroz largo fino 00000."],
  ["ALM-008", "Harina 000", "Pureza", "cat_alm", "1 kg", "paquete", 1100, 800, 0, 50, [["Unidad", 1], ["Bolsón x10", 10, 3]], ["harina"], "Harina de trigo 000."],
  ["ALM-009", "Azúcar", "Ledesma", "cat_alm", "1 kg", "paquete", 1350, 1000, 280, 50, [["Unidad", 1], ["Bulto x10", 10, 3]], ["azucar"], "Azúcar blanca común."],
  ["ALM-010", "Puré de tomate", "Arcor", "cat_alm", "520 g", "unidad", 950, 680, 160, 48, [["Unidad", 1], ["Caja x12", 12, 3]], ["pure", "tomate"], "Puré de tomate en caja."],
  ["ALM-011", "Mayonesa", "Hellmann's", "cat_alm", "475 g", "unidad", 2350, 1800, 60, 24, [["Unidad", 1], ["Caja x12", 12, 3]], ["mayonesa"], "Mayonesa clásica doypack."],
  ["ALM-012", "Café molido", "La Virginia", "cat_alm", "500 g", "paquete", 6900, 5400, 22, 12, [["Unidad", 1]], ["cafe", "molido"], "Café torrado molido."],
  ["ALM-013", "Sal fina", "Celusal", "cat_alm", "500 g", "paquete", 650, 450, 130, 30, [["Unidad", 1], ["Caja x20", 20, 3]], ["sal"], "Sal fina de mesa."],
  ["BEB-001", "Gaseosa cola", "Coca-Cola", "cat_beb", "2,25 L", "botella", 3600, 2800, 200, 36, [["Unidad", 1], ["Pack x6", 6, 5]], ["coca", "gaseosa", "cola"], "Gaseosa sabor cola retornable no."],
  ["BEB-002", "Gaseosa lima-limón", "Sprite", "cat_beb", "2,25 L", "botella", 3300, 2550, 72, 36, [["Unidad", 1], ["Pack x6", 6, 5]], ["sprite", "gaseosa", "lima", "limon"], "Gaseosa lima-limón."],
  ["BEB-003", "Agua mineral sin gas", "Villavicencio", "cat_beb", "2 L", "botella", 1500, 1050, 130, 36, [["Unidad", 1], ["Pack x6", 6, 4]], ["agua", "mineral"], "Agua mineral natural."],
  ["BEB-004", "Cerveza rubia lata", "Quilmes", "cat_beb", "473 ml", "lata", 1700, 1250, 260, 48, [["Unidad", 1], ["Pack x6", 6, 3], ["Caja x24", 24, 6]], ["cerveza", "birra", "lata"], "Cerveza rubia en lata."],
  ["BEB-005", "Jugo en polvo naranja", "Tang", "cat_beb", "18 g", "sobre", 450, 300, 420, 100, [["Unidad", 1], ["Display x20", 20, 5]], ["jugo", "polvo", "naranja"], "Jugo en polvo para 1 litro."],
  ["BEB-006", "Vino tinto Malbec", "Toro", "cat_beb", "1 L", "botella", 2400, 1800, 10, 24, [["Unidad", 1], ["Caja x12", 12, 4]], ["vino", "tinto", "malbec"], "Vino tinto de mesa."],
  ["LIM-001", "Lavandina", "Ayudín", "cat_lim", "2 L", "botella", 1800, 1300, 100, 24, [["Unidad", 1], ["Caja x8", 8, 4]], ["lavandina", "cloro"], "Lavandina concentrada."],
  ["LIM-002", "Detergente", "Magistral", "cat_lim", "500 ml", "botella", 2100, 1600, 110, 24, [["Unidad", 1], ["Caja x12", 12, 4]], ["detergente", "lavavajilla"], "Detergente lavavajillas limón."],
  ["LIM-003", "Jabón líquido para ropa", "Skip", "cat_lim", "3 L", "botella", 11500, 9000, 30, 10, [["Unidad", 1], ["Caja x4", 4, 3]], ["jabon", "liquido", "ropa"], "Jabón líquido para lavarropas."],
  ["LIM-004", "Limpiador de pisos lavanda", "Poett", "cat_lim", "900 ml", "botella", 1600, 1150, 0, 20, [["Unidad", 1], ["Caja x12", 12, 4]], ["limpiador", "piso", "poett"], "Limpiador líquido perfumado."],
  ["LIM-005", "Esponja multiuso", "Mortimer", "cat_lim", "", "unidad", 700, 450, 150, 40, [["Unidad", 1], ["Display x12", 12, 4]], ["esponja"], "Esponja doble faz."],
  ["PER-001", "Papel higiénico 4 rollos", "Higienol", "cat_per", "30 m", "paquete", 2900, 2200, 80, 30, [["Unidad", 1], ["Bulto x12", 12, 4]], ["papel", "higienico"], "Papel higiénico hoja simple."],
  ["PER-002", "Shampoo", "Sedal", "cat_per", "340 ml", "unidad", 3800, 2900, 40, 12, [["Unidad", 1], ["Caja x12", 12, 3]], ["shampoo", "champu"], "Shampoo uso diario."],
  ["PER-003", "Pasta dental", "Colgate", "cat_per", "90 g", "unidad", 2300, 1700, 8, 24, [["Unidad", 1], ["Caja x12", 12, 3]], ["pasta", "dental", "dentifrico"], "Crema dental triple acción."],
  ["PER-004", "Jabón de tocador", "Dove", "cat_per", "90 g", "unidad", 1900, 1400, 96, 24, [["Unidad", 1], ["Caja x12", 12, 3]], ["jabon", "tocador"], "Jabón en barra cremoso."],
  ["PER-005", "Desodorante aerosol", "Rexona", "cat_per", "150 ml", "unidad", 3900, 3000, 36, 12, [["Unidad", 1]], ["desodorante"], "Desodorante antitranspirante."],
  ["LAC-001", "Leche entera", "La Serenísima", "cat_lac", "1 L", "sachet", 1450, 1100, 220, 60, [["Unidad", 1], ["Caja x12", 12, 3]], ["leche"], "Leche entera sachet."],
  ["LAC-002", "Yogur bebible frutilla", "Sancor", "cat_lac", "900 g", "unidad", 2200, 1650, 48, 24, [["Unidad", 1], ["Caja x6", 6, 3]], ["yogur", "yogurt", "frutilla"], "Yogur bebible entero."],
  ["LAC-003", "Queso cremoso", "La Paulina", "cat_lac", "1 kg", "kilo", 9800, 7600, 25, 10, [["Kilo", 1]], ["queso", "cremoso"], "Queso cremoso por kilo."],
  ["LAC-004", "Manteca", "La Serenísima", "cat_lac", "200 g", "unidad", 2600, 2000, 60, 20, [["Unidad", 1], ["Caja x10", 10, 3]], ["manteca"], "Manteca calidad extra."],
  ["CON-001", "Papas fritas congeladas", "McCain", "cat_con", "720 g", "bolsa", 3900, 3000, 40, 12, [["Unidad", 1], ["Caja x12", 12, 4]], ["papa", "papas", "frita", "congelada"], "Papas pre-fritas congeladas."],
  ["CON-002", "Hamburguesas clásicas x4", "Paty", "cat_con", "320 g", "caja", 3600, 2800, 60, 20, [["Unidad", 1], ["Bulto x12", 12, 4]], ["hamburguesa"], "Hamburguesas de carne vacuna."],
  ["CON-003", "Medallones de pollo", "Granja del Sol", "cat_con", "380 g", "caja", 4100, 3200, 4, 12, [["Unidad", 1], ["Bulto x10", 10, 4]], ["medallon", "pollo"], "Medallones de pollo rebozados."],
  ["GAL-001", "Galletitas Oreo", "Oreo", "cat_gal", "118 g", "paquete", 1250, 900, 220, 48, [["Unidad", 1], ["Caja x24", 24, 4]], ["galletita", "oreo"], "Galletitas rellenas sabor vainilla."],
  ["GAL-002", "Galletitas de agua Criollitas", "Bagley", "cat_gal", "300 g", "paquete", 1350, 980, 150, 40, [["Unidad", 1], ["Caja x20", 20, 4]], ["galletita", "agua", "criollita"], "Galletitas de agua tripack."],
  ["GAL-003", "Galletitas Chocolinas", "Bagley", "cat_gal", "170 g", "paquete", 1500, 1100, 90, 40, [["Unidad", 1], ["Caja x24", 24, 4]], ["galletita", "chocolina", "chocolate"], "Galletitas de chocolate."],
  ["DES-001", "Vasos descartables x50", "Darnel", "cat_des", "200 cc", "paquete", 1900, 1300, 70, 20, [["Unidad", 1], ["Bulto x20", 20, 4]], ["vaso", "descartable"], "Vasos plásticos transparentes."],
  ["DES-002", "Bolsas de residuo 50x70 x30", "Rendidor", "cat_des", "", "paquete", 1200, 800, 100, 30, [["Unidad", 1], ["Bulto x25", 25, 4]], ["bolsa", "residuo", "basura"], "Bolsas de consorcio."],
  ["DES-003", "Servilletas de papel x100", "Elite", "cat_des", "", "paquete", 1100, 750, 3, 20, [["Unidad", 1], ["Bulto x30", 30, 4]], ["servilleta", "papel"], "Servilletas blancas."],
];

const PRICE_LISTS: Omit<PriceList, "createdAt" | "prices">[] = [
  { id: "pl_min", name: "Lista Minorista", kind: "minorista", description: "Precio de referencia para kioscos y comercios chicos.", adjustmentPct: 0 },
  { id: "pl_may", name: "Lista Mayorista", kind: "mayorista", description: "Almacenes y despensas con compra semanal.", adjustmentPct: -8 },
  { id: "pl_dis", name: "Lista Distribuidor", kind: "distribuidor", description: "Autoservicios y revendedores de volumen.", adjustmentPct: -15 },
  { id: "pl_esp", name: "Especial Supermercados", kind: "especial", description: "Condiciones especiales negociadas.", adjustmentPct: -10 },
];

/** Zonas de reparto de la demo (localidades del oeste del conurbano). */
export const DEMO_ZONES: DeliveryZone[] = [
  { id: "zona_moron", name: "Morón y alrededores", cities: ["Morón", "Haedo", "Castelar", "Ituzaingó"], days: [2, 5] },
  { id: "zona_ramos", name: "Ramos Mejía y Hurlingham", cities: ["Ramos Mejía", "Hurlingham"], days: [1, 4] },
];

const CLIENTS: Omit<Client, "createdAt">[] = [
  { id: "cli_donpedro", name: "Almacén Don Pedro", legalName: "Gómez Pedro Alberto", cuit: "20-28765432-1", contactName: "Pedro Gómez", phone: "11 5555-0101", email: "donpedro@demo.local", address: "Av. Rivadavia 17250", city: "Haedo", priceListId: "pl_may", active: true, notes: "Prefiere entregas por la mañana. Paga en efectivo.", creditLimit: 300000 },
  { id: "cli_kiosco24", name: "Kiosco 24", contactName: "Lucía Fernández", phone: "11 5555-0102", email: "kiosco24@demo.local", address: "Belgrano 512", city: "Morón", priceListId: "pl_min", active: true, notes: "Abre las 24 hs. Pedidos chicos y frecuentes." },
  { id: "cli_laesquina", name: "Supermercado La Esquina", legalName: "La Esquina S.R.L.", cuit: "30-71234567-8", contactName: "Marcelo Ruiz", phone: "11 5555-0103", email: "compras@laesquina.demo.local", address: "Av. Gaona 3400", city: "Ramos Mejía", priceListId: "pl_esp", active: true, notes: "Facturación A. Recibe de 7 a 11 hs." },
  { id: "cli_sanmartin", name: "Autoservicio San Martín", legalName: "Autoservicio San Martín S.A.", cuit: "30-70987654-3", contactName: "Jorge Medina", phone: "11 5555-0104", email: "sanmartin@demo.local", address: "San Martín 1890", city: "Ituzaingó", priceListId: "pl_dis", active: true },
  { id: "cli_belgrano", name: "Despensa Belgrano", contactName: "Rosa Paz", phone: "11 5555-0105", address: "Belgrano 2210", city: "Castelar", priceListId: "pl_may", active: true },
  { id: "cli_norte", name: "Minimercado Norte", legalName: "Norte Alimentos S.R.L.", cuit: "30-71555444-2", contactName: "Diego Sosa", phone: "11 5555-0106", email: "mininorte@demo.local", address: "Av. Vergara 980", city: "Hurlingham", priceListId: "pl_may", active: true },
  { id: "cli_losamigos", name: "Almacén Los Amigos", contactName: "Carlos Ibáñez", phone: "11 5555-0107", address: "Pueyrredón 455", city: "Morón", priceListId: "pl_min", active: true, notes: "Suele pedir por WhatsApp con fotos de la lista.", creditLimit: 60000 },
  { id: "cli_avenida", name: "Kiosco Avenida", contactName: "Sofía Romero", phone: "11 5555-0108", email: "kioscoavenida@demo.local", address: "Av. de Mayo 120", city: "Ramos Mejía", priceListId: "pl_min", active: true },
  { id: "cli_elsol", name: "Maxikiosco El Sol", contactName: "Martina Acosta", phone: "11 5555-0110", email: "elsol@demo.local", address: "Arias 1430", city: "Castelar", priceListId: "pl_min", active: true, notes: "Pedía todas las semanas por el portal." },
  { id: "cli_elcruce", name: "Bar El Cruce", contactName: "Ernesto Vidal", phone: "11 5555-0109", address: "Rivadavia 990", city: "Morón", priceListId: "pl_min", active: false, notes: "Cerrado temporalmente." },
];

type Line = [sku: string, presIndex: number, qty: number];
interface OrderSpec {
  d: number; // días atrás
  h: number; // hora
  c: string;
  ch: OrderChannel;
  s: OrderStatus;
  items: Line[];
  notes?: string;
  sourceText?: string;
  discount?: number;
}

const ORDERS: OrderSpec[] = [
  // Historial (entregados) para construir hábitos de compra
  // Cliente semanal que dejó de pedir (aparece en "Clientes para contactar").
  { d: 30, h: 10, c: "cli_elsol", ch: "portal", s: "entregado", items: [["BEB-001", 0, 6], ["GAL-001", 0, 12], ["BEB-004", 0, 24]] },
  { d: 23, h: 10, c: "cli_elsol", ch: "portal", s: "entregado", items: [["BEB-001", 0, 6], ["GAL-001", 0, 12], ["BEB-004", 0, 24]] },
  { d: 16, h: 11, c: "cli_elsol", ch: "portal", s: "entregado", items: [["BEB-001", 0, 6], ["GAL-002", 0, 12], ["BEB-004", 0, 24]] },
  { d: 27, h: 9, c: "cli_donpedro", ch: "whatsapp", s: "entregado", items: [["ALM-001", 1, 1], ["ALM-003", 0, 10], ["ALM-005", 0, 6], ["LIM-001", 0, 4]] },
  { d: 24, h: 10, c: "cli_laesquina", ch: "email", s: "entregado", items: [["BEB-001", 1, 4], ["LAC-001", 1, 2], ["GAL-001", 1, 1], ["ALM-009", 1, 1]] },
  { d: 21, h: 11, c: "cli_sanmartin", ch: "telefono", s: "entregado", items: [["BEB-004", 2, 2], ["ALM-007", 1, 2], ["ALM-003", 1, 1], ["LIM-002", 1, 1]] },
  { d: 20, h: 9, c: "cli_donpedro", ch: "whatsapp", s: "entregado", items: [["ALM-001", 1, 1], ["ALM-003", 0, 12], ["ALM-005", 0, 5], ["GAL-002", 0, 6]] },
  { d: 17, h: 16, c: "cli_kiosco24", ch: "portal", s: "entregado", items: [["BEB-001", 0, 6], ["GAL-001", 0, 12], ["BEB-005", 1, 1]] },
  { d: 14, h: 10, c: "cli_norte", ch: "whatsapp", s: "entregado", items: [["LAC-001", 1, 1], ["LAC-004", 0, 6], ["ALM-010", 1, 1], ["PER-004", 0, 6]] },
  { d: 13, h: 9, c: "cli_donpedro", ch: "presencial", s: "entregado", items: [["ALM-001", 1, 1], ["ALM-003", 0, 10], ["ALM-005", 0, 6], ["LIM-001", 0, 3]] },
  { d: 12, h: 15, c: "cli_belgrano", ch: "telefono", s: "cancelado", items: [["ALM-002", 0, 6], ["ALM-009", 0, 10]], notes: "El cliente canceló: compró en otro proveedor." },
  { d: 10, h: 11, c: "cli_laesquina", ch: "email", s: "entregado", items: [["BEB-001", 1, 5], ["BEB-002", 1, 2], ["LAC-001", 1, 2], ["GAL-003", 1, 1]] },
  { d: 8, h: 10, c: "cli_losamigos", ch: "foto", s: "entregado", items: [["ALM-005", 0, 4], ["ALM-007", 0, 6], ["LIM-002", 0, 3], ["PER-001", 0, 4]], notes: "Cargado desde foto de lista manuscrita." },
  // Últimos 7 días
  { d: 6, h: 9, c: "cli_donpedro", ch: "whatsapp", s: "entregado", items: [["ALM-001", 1, 1], ["ALM-003", 0, 10], ["ALM-005", 0, 5], ["BEB-001", 0, 6]] },
  { d: 6, h: 14, c: "cli_avenida", ch: "portal", s: "entregado", items: [["BEB-004", 1, 4], ["GAL-001", 0, 10], ["BEB-003", 0, 6]] },
  { d: 5, h: 10, c: "cli_sanmartin", ch: "telefono", s: "entregado", items: [["BEB-004", 2, 2], ["ALM-007", 1, 2], ["ALM-009", 1, 2], ["LAC-001", 1, 2]], discount: 2 },
  { d: 4, h: 11, c: "cli_kiosco24", ch: "portal", s: "entregado", items: [["BEB-001", 0, 6], ["GAL-001", 0, 12], ["GAL-003", 0, 6]] },
  { d: 4, h: 17, c: "cli_norte", ch: "whatsapp", s: "cancelado", items: [["CON-001", 0, 6]], notes: "Duplicado de otro pedido." },
  { d: 3, h: 9, c: "cli_laesquina", ch: "email", s: "listo", items: [["BEB-001", 1, 4], ["LAC-001", 1, 2], ["LAC-002", 1, 2], ["GAL-002", 1, 1]], notes: "Entregar por la puerta de carga." },
  { d: 2, h: 10, c: "cli_belgrano", ch: "telefono", s: "en_preparacion", items: [["ALM-002", 0, 6], ["ALM-009", 0, 10], ["ALM-013", 0, 10], ["LIM-001", 0, 4]] },
  { d: 2, h: 16, c: "cli_losamigos", ch: "whatsapp", s: "confirmado", items: [["ALM-005", 0, 4], ["ALM-003", 0, 6], ["PER-001", 0, 4], ["DES-002", 0, 5]] },
  { d: 1, h: 9, c: "cli_sanmartin", ch: "telefono", s: "confirmado", items: [["BEB-004", 2, 2], ["BEB-003", 1, 3], ["ALM-007", 1, 1]] },
  { d: 1, h: 15, c: "cli_avenida", ch: "portal", s: "pendiente_revision", items: [["BEB-002", 0, 6], ["GAL-001", 0, 12], ["PER-003", 0, 24]], notes: "Si no hay pasta dental, reemplazar por otra marca." },
  // Hoy
  { d: 0, h: 8, c: "cli_donpedro", ch: "whatsapp", s: "pendiente_revision", items: [["ALM-001", 1, 10], ["ALM-003", 0, 10], ["ALM-008", 0, 10], ["ALM-005", 0, 5]], notes: "Pidió 10 cajas de aceite: confirmar si no quiso decir 10 unidades.", sourceText: "Buen día! Mandame 10 cajas de aceite natura, 10 spaghetti, 10 harinas y 5 yerbas playadito. Gracias" },
  { d: 0, h: 9, c: "cli_kiosco24", ch: "portal", s: "recibido", items: [["BEB-001", 1, 1], ["BEB-005", 1, 1], ["GAL-003", 0, 6]] },
  { d: 0, h: 10, c: "cli_norte", ch: "whatsapp", s: "confirmado", items: [["LAC-001", 1, 1], ["LAC-004", 0, 6], ["PER-004", 0, 6], ["LIM-002", 0, 6]] },
  { d: 0, h: 11, c: "cli_laesquina", ch: "email", s: "recibido", items: [["BEB-001", 1, 6], ["BEB-003", 1, 4], ["CON-002", 0, 12]] },
];

const PATH: Record<OrderStatus, OrderStatus[]> = {
  recibido: [],
  pendiente_revision: [],
  confirmado: ["confirmado"],
  en_preparacion: ["confirmado", "en_preparacion"],
  listo: ["confirmado", "en_preparacion", "listo"],
  entregado: ["confirmado", "en_preparacion", "listo", "entregado"],
  cancelado: ["cancelado"],
};

export function createSeedDatabase(now = new Date()): Database {
  const t0 = new Date(now.getTime() - 30 * 86400000).toISOString();
  const db: Database = {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      dataVersion: DEMO_DATA_VERSION,
      businessName: "Distribuidora Central",
      address: "Av. Juan B. Justo 4500, Morón, Buenos Aires",
      phone: "11 4000-1234",
      email: "ventas@distribuidoracentral.demo.local",
      contactName: "Martín Álvarez",
      whatsapp: "11 5000-1234",
      currency: "ARS",
      units: ["unidad", "botella", "paquete", "lata", "sachet", "bolsa", "caja", "kilo", "sobre"],
      display: { compactTables: false, showCostInProducts: true },
      orders: {
        unusualQtyFactor: 3,
        allowPriceEdit: true,
        autoReserveOnPreparation: true,
        portalInitialStatus: "recibido",
        nextOrderNumber: 1001,
      },
      delivery: { zones: DEMO_ZONES.map((z) => ({ ...z, cities: [...z.cities], days: [...z.days] })), cutoffHour: 18 },
    },
    categories: CATEGORIES.map(([id, name]) => ({ id, name })),
    products: [],
    priceLists: PRICE_LISTS.map((l) => ({ ...l, prices: {}, createdAt: t0 })),
    priceChanges: [],
    clients: CLIENTS.map((c, i) => ({ ...c, createdAt: new Date(now.getTime() - (200 - i * 15) * 86400000).toISOString() })),
    orders: [],
    movements: [],
    payments: [],
    audit: [],
  };

  db.products = PRODUCTS.map(([sku, name, brand, cat, size, baseUnit, price, cost, , min, pres, keywords, description]) => ({
    id: `prd_${sku.toLowerCase().replace("-", "")}`,
    sku,
    name,
    brand,
    categoryId: cat,
    description,
    size,
    baseUnit,
    presentations: pres.map(([pn, factor, disc], i) => ({ id: `pres_${sku.toLowerCase().replace("-", "")}_${i}`, name: pn, factor, discountPct: disc ?? 0 })),
    price,
    cost,
    stock: 0,
    reserved: 0,
    minStock: min,
    active: true,
    keywords,
    createdAt: t0,
    updatedAt: t0,
  })) satisfies Product[];
  logAudit(db, "sistema", "alta", `Carga inicial de datos de demostración (${db.products.length} productos, ${db.clients.length} clientes)`, undefined, t0);

  // Stock inicial: lo que se venderá en entregas/reservas + el nivel objetivo, para terminar en los niveles definidos.
  const bySku = new Map(db.products.map((p) => [p.sku, p]));
  PRODUCTS.forEach(([sku, , , , , , , , target]) => {
    const p = bySku.get(sku)!;
    const delivered = ORDERS.filter((o) => o.s === "entregado").flatMap((o) => o.items.filter((i) => i[0] === sku).map((i) => i[2] * p.presentations[i[1]].factor)).reduce((a, b) => a + b, 0);
    const initial = target + delivered;
    if (initial > 0) applyMovement(db, p.id, "ingreso", initial, { at: t0, note: "Stock inicial", silentAudit: true });
  });

  // Precios propios de algunas listas
  db.priceLists.find((l) => l.id === "pl_may")!.prices = { prd_alm001: 2390, prd_alm005: 4700 };
  db.priceLists.find((l) => l.id === "pl_esp")!.prices = { prd_beb001: 3050, prd_lac001: 1250, prd_beb002: 2850 };

  // Pedidos
  const sorted = [...ORDERS].sort((a, b) => b.d - a.d || a.h - b.h);
  for (const spec of sorted) {
    const created = new Date(now);
    created.setDate(created.getDate() - spec.d);
    created.setHours(spec.h, (spec.h * 7) % 60, 0, 0);
    let ts = Math.min(created.getTime(), now.getTime() - 60 * 60000);
    const at = () => new Date(ts).toISOString();
    const order = createOrder(db, {
      clientId: spec.c,
      channel: spec.ch,
      status: spec.s === "pendiente_revision" ? "pendiente_revision" : "recibido",
      items: spec.items.map(([sku, pi, q], i) => {
        const p = bySku.get(sku)!;
        return { key: `seed${i}`, productId: p.id, presentationId: p.presentations[pi].id, quantity: q };
      }),
      notes: spec.notes,
      sourceText: spec.sourceText,
      discountPct: spec.discount,
      actor: spec.ch === "portal" ? `Portal: ${db.clients.find((c) => c.id === spec.c)!.name}` : "Administrador",
      at: at(),
    });
    for (const st of PATH[spec.s]) {
      ts = Math.min(ts + (spec.d === 0 ? 15 : 150) * 60000, now.getTime() - 5 * 60000);
      changeStatus(db, order.id, st, { at: at() });
    }
  }
  // Pedidos abiertos de ejemplo: si su fecha de entrega quedó en el pasado, pasan al próximo
  // reparto (así la demo no abre con entregas vencidas según el día de la semana).
  const todayKey = dayKey(now);
  for (const o of db.orders) {
    if (o.status === "entregado" || o.status === "cancelado" || !o.deliveryDate || o.deliveryDate >= todayKey) continue;
    o.deliveryDate = nextDelivery(db, o.clientId, now)?.date ?? o.deliveryDate;
  }

  // Cobranza: la mayoría de las entregas cobradas; algunas parciales o pendientes para mostrar saldos.
  const methods = ["efectivo", "transferencia", "transferencia", "cheque"] as const;
  db.orders
    .filter((o) => o.status === "entregado")
    .sort((a, b) => (a.deliveredAt ?? "").localeCompare(b.deliveredAt ?? ""))
    .forEach((o, i) => {
      const total = orderTotals(o).total;
      const share = i % 5 === 1 ? 0 : i % 5 === 3 ? 0.5 : 1;
      if (!share) return;
      const at = new Date(Math.min(new Date(o.deliveredAt!).getTime() + 2 * 86400000, now.getTime() - 3600000)).toISOString();
      registerPayment(db, { clientId: o.clientId, amount: share === 1 ? total : Math.round(total * share), method: methods[i % 4], orderId: o.id, at, note: share < 1 ? "Pago a cuenta" : undefined });
    });
  db.payments.sort((a, b) => b.at.localeCompare(a.at));
  db.orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  db.audit.sort((a, b) => b.at.localeCompare(a.at));
  db.movements.sort((a, b) => b.at.localeCompare(a.at));
  return db;
}

/**
 * Base vacía para empezar con los datos propios (prueba real):
 * conserva el nombre y los datos de contacto de la distribuidora, una lista de
 * precios general y las unidades; sin productos, clientes, pedidos ni zonas.
 */
export function createEmptyDatabase(keep: Pick<Database["settings"], "businessName" | "address" | "phone" | "email" | "contactName" | "whatsapp" | "logo">): Database {
  const base = createSeedDatabase();
  const at = new Date().toISOString();
  return {
    ...base,
    settings: { ...base.settings, ...keep, delivery: { zones: [], cutoffHour: 18 }, orders: { ...base.settings.orders, nextOrderNumber: 1 } },
    categories: [],
    products: [],
    priceLists: [{ id: "pl_general", name: "Lista general", kind: "mayorista", description: "Precio base de cada producto", adjustmentPct: 0, prices: {}, createdAt: at }],
    priceChanges: [],
    clients: [],
    orders: [],
    movements: [],
    payments: [],
    audit: [{ id: "aud_inicio", at, entity: "sistema", action: "alta", description: "Se empezó de cero: datos de ejemplo eliminados" }],
  };
}
