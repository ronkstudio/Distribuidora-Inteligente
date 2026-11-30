/**
 * Modelo de dominio de la plataforma.
 * Todas las entidades son serializables (JSON) para poder persistirlas en
 * localStorage hoy y migrarlas a tablas (p. ej. Supabase/Postgres) mañana:
 * cada colección de `Database` corresponde a una tabla y cada `id` a su PK.
 */

export type ID = string;
export type ISODate = string;

export interface Category {
  id: ID;
  name: string;
}

/** Forma de venta de un producto. `factor` = unidades base que contiene. */
export interface Presentation {
  id: ID;
  name: string; // "Unidad", "Caja x12", "Pack x6"
  factor: number; // 1, 12, 6
  /** Descuento % aplicado al precio por presentación (p. ej. caja cerrada). */
  discountPct: number;
}

export interface Product {
  id: ID;
  sku: string;
  name: string;
  brand: string;
  categoryId: ID;
  description: string;
  /** Contenido de la unidad base: "900 ml", "1 kg", "2,25 L". */
  size: string;
  /** Unidad base de stock y de venta mínima: "unidad", "paquete", "botella". */
  baseUnit: string;
  presentations: Presentation[];
  /** Precio base por unidad base (lista general). */
  price: number;
  cost: number;
  /** Stock físico en unidades base. */
  stock: number;
  /** Stock reservado por pedidos en preparación (unidades base). */
  reserved: number;
  minStock: number;
  active: boolean;
  image?: string; // dataURL redimensionada
  /** Sinónimos para el intérprete de texto: "aceite girasol", "lavandina". */
  keywords: string[];
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type PriceListKind = "mayorista" | "minorista" | "distribuidor" | "especial" | "personalizada";

export interface PriceList {
  id: ID;
  name: string;
  kind: PriceListKind;
  description: string;
  /** Ajuste % sobre el precio base para los productos sin precio propio. */
  adjustmentPct: number;
  /** Precio por unidad base fijado explícitamente para un producto. */
  prices: Record<ID, number>;
  createdAt: ISODate;
}

export interface PriceChange {
  id: ID;
  at: ISODate;
  productId: ID;
  /** null = precio base del producto. */
  priceListId: ID | null;
  oldPrice: number | null;
  newPrice: number | null;
  note?: string;
}

export interface Client {
  id: ID;
  name: string; // nombre comercial
  legalName?: string;
  cuit?: string;
  contactName: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  createdAt: ISODate;
  priceListId: ID;
  active: boolean;
  notes?: string;
  /** Límite de crédito (saldo deudor máximo). Sin valor = sin límite. */
  creditLimit?: number;
  /** Clave del enlace propio al portal (solo con datos en la nube). */
  portalToken?: string;
}

export const ORDER_STATUSES = [
  "recibido",
  "pendiente_revision",
  "confirmado",
  "en_preparacion",
  "listo",
  "entregado",
  "cancelado",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_CHANNELS = [
  "portal",
  "whatsapp",
  "telefono",
  "email",
  "presencial",
  "texto",
  "foto",
] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

/** Estado del stock del pedido: evita reservar o descontar dos veces. */
export type StockState = "none" | "reserved" | "deducted";

export interface OrderItem {
  id: ID;
  productId: ID;
  presentationId: ID;
  quantity: number; // en presentaciones
  /** Precio por presentación congelado en el pedido. */
  unitPrice: number;
  /** Precio de lista vigente al momento de cargar el ítem (para detectar cambios manuales). */
  listPrice: number;
  /** Costo por presentación al momento de cargar el ítem (para el margen). Pedidos viejos: sin dato. */
  unitCost?: number;
  // Instantáneas para que el histórico no dependa del catálogo actual:
  productName: string;
  presentationName: string;
  factor: number;
  sku: string;
}

export interface Attachment {
  id: ID;
  name: string;
  type: string;
  size: number;
  /** Contenido en la demo (en el navegador). Con cuenta queda vacío y se usa `path`. */
  dataUrl: string;
  /** Ruta en Supabase Storage (bucket "adjuntos"), con cuenta. */
  path?: string;
  addedAt: ISODate;
}

export interface OrderEvent {
  id: ID;
  at: ISODate;
  type: "creado" | "estado" | "edicion" | "nota" | "stock";
  description: string;
  actor: string; // "Administrador", "Portal: Kiosco 24"
}

export interface Order {
  id: ID;
  number: number;
  clientId: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
  channel: OrderChannel;
  status: OrderStatus;
  items: OrderItem[];
  discountPct: number;
  notes: string;
  /** Mensaje original (carga por texto). */
  sourceText?: string;
  deliveryAddress?: string;
  deliveryDate?: string; // YYYY-MM-DD
  attachments: Attachment[];
  stockState: StockState;
  /** Lista de precios usada al cotizar (referencia). */
  priceListId: ID;
  history: OrderEvent[];
  /** Fecha de entrega efectiva (genera la deuda en la cuenta corriente). */
  deliveredAt?: ISODate;
}

export const PAYMENT_METHODS = ["efectivo", "transferencia", "cheque", "otro"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Cobro registrado a mano (no hay integración de pagos). Se imputa a la deuda más antigua. */
export interface Payment {
  id: ID;
  at: ISODate;
  clientId: ID;
  amount: number;
  method: PaymentMethod;
  note?: string;
  /** Pedido de referencia (opcional, solo informativo). */
  orderId?: ID;
}

export type MovementType = "ingreso" | "egreso" | "ajuste" | "reserva" | "liberacion" | "entrega";

export interface InventoryMovement {
  id: ID;
  at: ISODate;
  productId: ID;
  type: MovementType;
  /** Unidades base. Positivo suma, negativo resta (sobre stock o reserva según tipo). */
  quantity: number;
  stockAfter: number;
  reservedAfter: number;
  orderId?: ID;
  note?: string;
}

export type AuditEntity = "pedido" | "producto" | "cliente" | "inventario" | "precio" | "cobranza" | "configuracion" | "sistema";

export interface AuditEntry {
  id: ID;
  at: ISODate;
  entity: AuditEntity;
  action: string; // "alta", "baja", "modificacion", "estado", ...
  description: string;
  refId?: ID;
}

/** Zona de reparto: localidades que se entregan los mismos días. */
export interface DeliveryZone {
  id: ID;
  name: string;
  /** Localidades (se comparan sin acentos ni mayúsculas con la localidad del cliente). */
  cities: string[];
  /** Días de entrega: 0 = domingo … 6 = sábado. */
  days: number[];
}

export interface Settings {
  /** Versión de los datos de ejemplo con la que se crearon estos datos (ver DEMO_DATA_VERSION). */
  dataVersion?: number;
  businessName: string;
  logo?: string;
  address: string;
  phone: string;
  email: string;
  contactName: string;
  whatsapp: string;
  /** Horario de atención, texto libre (se muestra en el portal). */
  hours?: string;
  /** Horario por día, de lunes a domingo (ver services/schedule). `hours` es su resumen. */
  schedule?: { open: boolean; ranges: { from: string; to: string }[] }[];
  currency: "ARS";
  units: string[];
  display: {
    compactTables: boolean;
    showCostInProducts: boolean;
  };
  orders: {
    /** Factor sobre la cantidad habitual para marcar "cantidad inusual". */
    unusualQtyFactor: number;
    /** Permiso (demo, sin autenticación) para modificar precios en pedidos. */
    allowPriceEdit: boolean;
    /** Reservar stock automáticamente al pasar a "En preparación". */
    autoReserveOnPreparation: boolean;
    /** Estado inicial de los pedidos del portal. */
    portalInitialStatus: "recibido" | "pendiente_revision";
    nextOrderNumber: number;
  };
  delivery: {
    zones: DeliveryZone[];
    /** Hora límite (0–23) del día anterior a la entrega para entrar en ese reparto. */
    cutoffHour: number;
  };
}

export interface Database {
  schemaVersion: number;
  settings: Settings;
  categories: Category[];
  products: Product[];
  priceLists: PriceList[];
  priceChanges: PriceChange[];
  clients: Client[];
  orders: Order[];
  movements: InventoryMovement[];
  payments: Payment[];
  audit: AuditEntry[];
}
