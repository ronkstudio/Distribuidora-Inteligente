/**
 * Vista del portal de compradores, ACOTADA A UN CLIENTE.
 * La UI del portal solo consume esta función: nunca ve costos, otras listas
 * de precios, stock exacto ni pedidos de otros clientes.
 * (Con un backend real, esto sería un endpoint protegido por sesión del cliente.)
 */
import type { Database, ID, Order } from "../domain/types.ts";
import { available } from "./inventory.ts";
import { presentationPrice, listUnitPrice, orderTotals } from "./pricing.ts";
import { clientAccount } from "./accounts.ts";
import { nextDelivery } from "./delivery.ts";

export type Availability = "disponible" | "ultimas" | "sin_stock";

export interface PortalProduct {
  id: ID;
  name: string;
  brand: string;
  size: string;
  description: string;
  categoryId: ID;
  image?: string;
  baseUnit: string;
  availability: Availability;
  presentations: { id: ID; name: string; factor: number; price: number }[];
  keywords: string[];
}

export interface PortalOrder {
  id: ID;
  number: number;
  createdAt: string;
  status: Order["status"];
  deliveryDate?: string;
  total: number;
  items: { productId: ID; presentationId: ID; productName: string; presentationName: string; quantity: number; unitPrice: number }[];
}

export function portalView(db: Database, clientId: ID) {
  const client = db.clients.find((c) => c.id === clientId && c.active);
  if (!client) return null;
  const products: PortalProduct[] = db.products
    .filter((p) => p.active)
    .map((p) => {
      const unit = listUnitPrice(db, p, client.priceListId);
      const a = available(p);
      return {
        id: p.id,
        name: p.name,
        brand: p.brand,
        size: p.size,
        description: p.description,
        categoryId: p.categoryId,
        image: p.image,
        baseUnit: p.baseUnit,
        keywords: p.keywords,
        availability: a <= 0 ? "sin_stock" : a <= p.minStock ? "ultimas" : "disponible",
        presentations: p.presentations.map((x) => ({ id: x.id, name: x.name, factor: x.factor, price: presentationPrice(unit, x) })),
      };
    });
  const orders: PortalOrder[] = db.orders
    .filter((o) => o.clientId === client.id)
    .map((o) => ({
      id: o.id,
      number: o.number,
      createdAt: o.createdAt,
      status: o.status,
      deliveryDate: o.deliveryDate,
      total: orderTotals(o).total,
      items: o.items.map((i) => ({ productId: i.productId, presentationId: i.presentationId, productName: i.productName, presentationName: i.presentationName, quantity: i.quantity, unitPrice: i.unitPrice })),
    }));
  return {
    client: { id: client.id, name: client.name, contactName: client.contactName, address: `${client.address}, ${client.city}` },
    business: { name: db.settings.businessName, logo: db.settings.logo, phone: db.settings.phone, whatsapp: db.settings.whatsapp, email: db.settings.email, address: db.settings.address, contactName: db.settings.contactName, hours: db.settings.hours ?? "" },
    categories: db.categories.filter((c) => products.some((p) => p.categoryId === c.id)),
    products,
    orders,
    delivery: (() => {
      const n = nextDelivery(db, client.id);
      return n ? { date: n.date, deadline: n.deadline, zone: n.zone.name } : undefined;
    })(),
    // Solo el saldo y lo impago: sin límites de crédito ni datos internos.
    account: (() => {
      const a = clientAccount(db, client.id);
      return { balance: a.balance, unpaid: a.unpaid.map((u) => ({ orderId: u.order.id, number: u.order.number, due: u.due, days: u.days })) };
    })(),
  };
}

export type PortalView = NonNullable<ReturnType<typeof portalView>>;
