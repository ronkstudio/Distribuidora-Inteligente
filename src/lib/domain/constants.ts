import type { MovementType, OrderChannel, OrderStatus, PriceListKind } from "./types.ts";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  recibido: "Recibido",
  pendiente_revision: "Pendiente de revisión",
  confirmado: "Confirmado",
  en_preparacion: "En preparación",
  listo: "Listo para entregar",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

export type Tone = "neutral" | "blue" | "green" | "orange" | "red" | "violet" | "slate";

export const STATUS_TONE: Record<OrderStatus, Tone> = {
  recibido: "slate",
  pendiente_revision: "orange",
  confirmado: "blue",
  en_preparacion: "violet",
  listo: "blue",
  entregado: "green",
  cancelado: "red",
};

export const CHANNEL_LABEL: Record<OrderChannel, string> = {
  portal: "Portal de compras",
  whatsapp: "WhatsApp (carga manual)",
  telefono: "Teléfono",
  email: "Email",
  presencial: "Presencial",
  texto: "Texto pegado",
  foto: "Foto / archivo",
};

/** Versión corta para tablas. */
export const CHANNEL_SHORT: Record<OrderChannel, string> = {
  portal: "Portal",
  whatsapp: "WhatsApp",
  telefono: "Teléfono",
  email: "Email",
  presencial: "Presencial",
  texto: "Texto",
  foto: "Foto",
};

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  ingreso: "Ingreso",
  egreso: "Egreso",
  ajuste: "Ajuste manual",
  reserva: "Reserva por pedido",
  liberacion: "Liberación de reserva",
  entrega: "Entrega de pedido",
};

export const PRICE_LIST_KIND_LABEL: Record<PriceListKind, string> = {
  mayorista: "Mayorista",
  minorista: "Minorista",
  distribuidor: "Distribuidor",
  especial: "Especial",
  personalizada: "Personalizada",
};

/**
 * Transiciones de estado permitidas desde la interfaz.
 * El efecto sobre el stock se resuelve en services/orders.ts.
 */
export const STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  recibido: ["pendiente_revision", "confirmado", "cancelado"],
  pendiente_revision: ["confirmado", "cancelado"],
  confirmado: ["en_preparacion", "pendiente_revision", "cancelado"],
  en_preparacion: ["listo", "confirmado", "cancelado"],
  listo: ["entregado", "en_preparacion", "cancelado"],
  entregado: [],
  cancelado: ["recibido"],
};

/** Estados en los que el pedido ya no se puede editar. */
export const LOCKED_STATUSES: OrderStatus[] = ["entregado", "cancelado"];

/** Estados "abiertos" (no finalizados). */
export const OPEN_STATUSES: OrderStatus[] = ["recibido", "pendiente_revision", "confirmado", "en_preparacion", "listo"];

export const SCHEMA_VERSION = 1;
/** Versión de los datos de ejemplo: si los guardados son anteriores, se ofrece cargar los nuevos. */
export const DEMO_DATA_VERSION = 2;
export const STORAGE_KEY = "dc-mvp-db";
