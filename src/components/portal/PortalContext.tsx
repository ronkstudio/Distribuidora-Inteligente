"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ID } from "@/lib/domain/types";
import { portalView, type PortalView } from "@/lib/services/portal";
import { useDb } from "@/lib/store/StoreProvider";
import { round2 } from "@/lib/utils/format";
import { portalHref } from "@/lib/routes";
import { cloudPortalHref } from "@/lib/cloud/supabase";

export interface CartLine {
  productId: ID;
  presentationId: ID;
  quantity: number;
}

interface Ctx {
  view: PortalView;
  cart: CartLine[];
  add: (productId: ID, presentationId: ID, qty: number) => void;
  setQty: (productId: ID, presentationId: ID, qty: number) => void;
  remove: (productId: ID, presentationId: ID) => void;
  replace: (lines: CartLine[]) => void;
  clear: () => void;
  /** Líneas con precio vigente; ignora productos que ya no existen o están inactivos. */
  priced: { line: CartLine; name: string; size: string; presentationName: string; price: number; subtotal: number; availability: string; image?: string; categoryId: string; factor: number }[];
  total: number;
  count: number;
  /** Ruta dentro del portal de este comercio: link("/catalogo?cat=x"). */
  link: (path: string) => string;
}

export const LAST_CLIENT_KEY = "dc-portal-ultimo";

const PortalCtx = createContext<Ctx | null>(null);

export function PortalProvider({ clientId, companyId, children, fallback }: { clientId: ID; /** Solo con datos en la nube: la distribuidora a la que compra. */ companyId?: string; children: React.ReactNode; fallback: React.ReactNode }) {
  const db = useDb();
  const view = useMemo(() => portalView(db, clientId), [db, clientId]);
  const key = companyId ? `dc-cart-nube-${companyId}-${clientId}` : `dc-cart-${clientId}`;
  const [cart, setCart] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      setCart(raw ? (JSON.parse(raw) as CartLine[]) : []);
    } catch {
      setCart([]);
    }
    setLoaded(true);
  }, [key]);

  useEffect(() => {
    if (loaded) localStorage.setItem(key, JSON.stringify(cart));
  }, [cart, key, loaded]);

  // Recordar el comercio: la app instalada en el celular vuelve directo a su tienda.
  const valid = !!view;
  useEffect(() => {
    if (valid && !companyId) localStorage.setItem(LAST_CLIENT_KEY, clientId);
  }, [valid, clientId, companyId]);

  const add = useCallback((productId: ID, presentationId: ID, qty: number) => {
    if (!(qty > 0)) return;
    setCart((c) => {
      const i = c.findIndex((l) => l.productId === productId && l.presentationId === presentationId);
      if (i >= 0) return c.map((l, k) => (k === i ? { ...l, quantity: Math.min(9999, l.quantity + qty) } : l));
      return [...c, { productId, presentationId, quantity: qty }];
    });
  }, []);
  const setQty = useCallback((productId: ID, presentationId: ID, qty: number) => {
    setCart((c) => (qty <= 0 ? c.filter((l) => !(l.productId === productId && l.presentationId === presentationId)) : c.map((l) => (l.productId === productId && l.presentationId === presentationId ? { ...l, quantity: Math.min(9999, Math.floor(qty)) } : l))));
  }, []);
  const remove = useCallback((productId: ID, presentationId: ID) => setCart((c) => c.filter((l) => !(l.productId === productId && l.presentationId === presentationId))), []);
  const replace = useCallback((lines: CartLine[]) => setCart(lines), []);
  const clear = useCallback(() => setCart([]), []);

  const priced = useMemo(() => {
    if (!view) return [];
    return cart.flatMap((line) => {
      const p = view.products.find((x) => x.id === line.productId);
      const pres = p?.presentations.find((x) => x.id === line.presentationId);
      if (!p || !pres) return [];
      return [{ line, name: p.name, size: p.size, presentationName: pres.name, price: pres.price, subtotal: round2(pres.price * line.quantity), availability: p.availability, image: p.image, categoryId: p.categoryId, factor: pres.factor }];
    });
  }, [cart, view]);

  if (!view) return <>{fallback}</>;
  const total = round2(priced.reduce((s, x) => s + x.subtotal, 0));
  const count = priced.reduce((s, x) => s + x.line.quantity, 0);
  return <PortalCtx.Provider value={{ view, cart, add, setQty, remove, replace, clear, priced, total, count, link: (p: string) => (companyId ? cloudPortalHref({ companyId, clientId }, p) : portalHref(clientId, p)) }}>{children}</PortalCtx.Provider>;
}

export function usePortal() {
  const v = useContext(PortalCtx);
  if (!v) throw new Error("usePortal fuera de PortalProvider");
  return v;
}
