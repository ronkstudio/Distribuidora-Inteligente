"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Database, ID, Order, Payment, Product } from "@/lib/domain/types";
import { createEmptyDatabase } from "@/lib/data/seed";
import { createOrder, cancelByClient } from "@/lib/services/orders";
import { nextDelivery } from "@/lib/services/delivery";
import { StaticStore, useStore } from "@/lib/store/StoreProvider";
import { useToast } from "@/components/ui/Toast";
import { uid } from "@/lib/utils/id";
import { cloudError, supabase } from "@/lib/cloud/supabase";
import type { Availability } from "@/lib/services/portal";

export interface PlaceOrderInput {
  clientId: ID;
  clientName: string;
  lines: { productId: ID; presentationId: ID; quantity: number }[];
  notes: string;
  deliveryAddress: string;
  deliveryDate?: string;
}

/** Lo que el portal puede hacer, con datos de ejemplo o contra el servidor. */
export interface PortalActions {
  /** true si el comercio compra de verdad (entró por su enlace). */
  cloud: boolean;
  placeOrder: (input: PlaceOrderInput) => Promise<{ id: ID } | undefined>;
  cancelOrder: (clientId: ID, orderId: ID) => Promise<boolean>;
}

const ActionsCtx = createContext<PortalActions | null>(null);

export function usePortalActions() {
  const v = useContext(ActionsCtx);
  if (!v) throw new Error("usePortalActions fuera del portal");
  return v;
}

/* ------------------------------- Demo ------------------------------- */

export function DemoPortalBackend({ children }: { children: React.ReactNode }) {
  const { mutate } = useStore();
  const value = useMemo<PortalActions>(
    () => ({
      cloud: false,
      placeOrder: async (input) => {
        const order = mutate((d) =>
          createOrder(d, {
            clientId: input.clientId,
            channel: "portal",
            status: d.settings.orders.portalInitialStatus,
            items: input.lines.map((l) => ({ key: uid("d"), ...l })),
            notes: input.notes,
            deliveryAddress: input.deliveryAddress,
            deliveryDate: input.deliveryDate,
            actor: `Portal: ${input.clientName}`,
          }),
        );
        return order ? { id: order.id } : undefined;
      },
      cancelOrder: async (clientId, orderId) => !!mutate((d) => cancelByClient(d, clientId, orderId), "Pedido cancelado"),
    }),
    [mutate],
  );
  return <ActionsCtx.Provider value={value}>{children}</ActionsCtx.Provider>;
}

/* ------------------------------- Nube ------------------------------- */

interface Tienda {
  settings: { businessName: string; logo?: string; phone: string; whatsapp: string; email: string; address?: string; contactName?: string; hours?: string; delivery: Database["settings"]["delivery"]; portalInitialStatus: "recibido" | "pendiente_revision" };
  client: { id: string; name: string; contactName: string; phone: string; address: string; city: string; createdAt: string };
  categories: { id: string; name: string }[];
  products: (Pick<Product, "id" | "sku" | "name" | "brand" | "categoryId" | "description" | "size" | "baseUnit" | "presentations" | "keywords" | "price"> & { image: string | null; availability: Availability })[];
  orders: (Omit<Order, "attachments" | "history" | "notes" | "stockState" | "priceListId" | "deliveryDate" | "deliveryAddress" | "deliveredAt"> & { deliveryDate: string | null; deliveryAddress: string | null; deliveredAt: string | null })[];
  payments: (Omit<Payment, "orderId" | "note"> & { orderId: string | null })[];
}

const iso = (v: string) => new Date(v).toISOString();

/**
 * Arma una base mínima con lo que devuelve el servidor para este comercio, para que el
 * portal use exactamente la misma lógica que en la demo (precios, saldo, próximo reparto).
 * El stock es ficticio: el servidor solo informa si hay, si quedan pocas o si no hay.
 */
function portalDatabase(t: Tienda): Database {
  const db = createEmptyDatabase({ businessName: t.settings.businessName, address: t.settings.address ?? "", phone: t.settings.phone, email: t.settings.email, contactName: t.settings.contactName ?? "", whatsapp: t.settings.whatsapp, logo: t.settings.logo ?? undefined });
  db.settings.hours = t.settings.hours ?? "";
  db.settings.delivery = t.settings.delivery;
  db.settings.orders.portalInitialStatus = t.settings.portalInitialStatus;
  db.priceLists = [];
  db.audit = [];
  db.categories = t.categories;
  db.products = t.products.map((p) => ({
    ...p,
    price: Number(p.price),
    presentations: p.presentations.map((x) => ({ ...x, factor: Number(x.factor), discountPct: Number(x.discountPct ?? 0) })),
    image: p.image ?? undefined,
    cost: 0,
    stock: p.availability === "sin_stock" ? 0 : p.availability === "ultimas" ? 1 : 1_000_000,
    reserved: 0,
    minStock: p.availability === "ultimas" ? 1 : 0,
    active: true,
    createdAt: "",
    updatedAt: "",
  }));
  db.clients = [{ ...t.client, createdAt: iso(t.client.createdAt), priceListId: "", active: true }];
  db.orders = t.orders.map((o) => ({
    ...o,
    createdAt: iso(o.createdAt),
    updatedAt: iso(o.updatedAt),
    discountPct: Number(o.discountPct),
    deliveryDate: o.deliveryDate ?? undefined,
    deliveryAddress: o.deliveryAddress ?? undefined,
    deliveredAt: o.deliveredAt ? iso(o.deliveredAt) : undefined,
    items: o.items.map((i) => ({ ...i, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice), listPrice: Number(i.listPrice), factor: Number(i.factor) })),
    attachments: [],
    history: [],
    notes: "",
    stockState: "none",
    priceListId: "",
  }));
  db.payments = t.payments.map((p) => ({ ...p, at: iso(p.at), amount: Number(p.amount), orderId: p.orderId ?? undefined }));
  return db;
}

export function CloudPortalBackend({ companyId, clientId, children, fallback }: { companyId: string; clientId: string; children: React.ReactNode; fallback: (msg: string) => React.ReactNode }) {
  const toast = useToast();
  const [db, setDb] = useState<Database | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const sb = supabase();
    const { data: s } = await sb.auth.getSession();
    if (!s.session) throw new Error("Abrí el enlace que te mandó tu distribuidora para entrar a tu tienda.");
    const { data, error } = await sb.rpc("portal_tienda", { p_company: companyId, p_client: clientId });
    if (error) throw error;
    setDb(portalDatabase(data as Tienda));
  }, [companyId, clientId]);

  useEffect(() => {
    load().catch(async (e) => {
      // ¿La distribuidora está suspendida? Entonces no es un problema de este celular.
      const { data: open } = await supabase().rpc("portal_disponible", { p_company: companyId }).then((r) => r, () => ({ data: true }));
      if (open === false) return setError("La tienda no está recibiendo pedidos por el momento. Consultá con tu distribuidora.");
      setError(/Sin acceso/.test(cloudError(e)) ? "Este celular ya no tiene acceso a la tienda. Pedile un enlace nuevo a tu distribuidora." : cloudError(e));
    });
    // Estado de pedidos al volver a la app.
    const onVisible = () => document.visibilityState === "visible" && load().catch(() => {});
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, companyId]);

  const value = useMemo<PortalActions>(
    () => ({
      cloud: true,
      placeOrder: async (input) => {
        try {
          const date = input.deliveryDate || (db ? nextDelivery(db, clientId)?.date : undefined);
          const { data, error } = await supabase().rpc("portal_crear_pedido", {
            p_company: companyId,
            p_client: clientId,
            p_items: input.lines.map((l) => ({ product_id: l.productId, presentation_id: l.presentationId, quantity: l.quantity })),
            p_notes: input.notes,
            p_address: input.deliveryAddress,
            p_delivery_date: date ?? null,
          });
          if (error) throw error;
          await load();
          return { id: (data as { order_id: string }[])[0].order_id };
        } catch (e) {
          toast.error(`No se pudo enviar el pedido: ${cloudError(e)}`);
          return undefined;
        }
      },
      cancelOrder: async (_client, orderId) => {
        try {
          const { error } = await supabase().rpc("portal_cancelar_pedido", { p_company: companyId, p_client: clientId, p_order: orderId });
          if (error) throw error;
          await load();
          toast.success("Pedido cancelado");
          return true;
        } catch (e) {
          toast.error(cloudError(e));
          return false;
        }
      },
    }),
    [companyId, clientId, db, load, toast],
  );

  if (error) return <>{fallback(error)}</>;
  if (!db) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-2 text-sm text-ink-3">
        <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" /> Cargando tu tienda…
      </div>
    );
  }
  return (
    <StaticStore db={db}>
      <ActionsCtx.Provider value={value}>{children}</ActionsCtx.Provider>
    </StaticStore>
  );
}
