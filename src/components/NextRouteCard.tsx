"use client";

import { ClipboardCheck, Truck } from "lucide-react";
import Link from "next/link";
import { isPreparable } from "@/lib/services/operations";
import { fmtDeliveryDay } from "@/lib/services/delivery";
import { orderTotals } from "@/lib/services/pricing";
import { useDb } from "@/lib/store/StoreProvider";
import { dayKey, fmtMoney0 } from "@/lib/utils/format";
import { Card, CardHeader } from "./ui/primitives";

/**
 * Lo que sale en el próximo reparto (hoy o mañana): cuántos pedidos, cuántos faltan
 * confirmar y accesos directos a las hojas de preparación y de reparto.
 */
export function NextRouteCard() {
  const db = useDb();
  const today = dayKey(new Date());
  const tomorrow = dayKey(new Date(Date.now() + 86400000));
  const open = db.orders.filter((o) => o.status !== "entregado" && o.status !== "cancelado" && o.deliveryDate);
  const pick = (d: string) => open.filter((o) => o.deliveryDate === d);
  // Si todavía hay entregas de hoy, se muestran esas; si no, las de mañana.
  const date = pick(today).length ? today : tomorrow;
  const orders = pick(date);
  const ready = orders.filter(isPreparable);
  const unconfirmed = orders.length - ready.length;
  const total = orders.reduce((s, o) => s + orderTotals(o).total, 0);
  const ids = encodeURIComponent(ready.map((o) => o.id).join(","));

  return (
    <Card padded={false}>
      <CardHeader title={`Reparto ${date === today ? "de hoy" : "de mañana"}`} subtitle={fmtDeliveryDay(date)} />
      {orders.length === 0 ? (
        <p className="px-5 py-5 text-sm text-ink-3">No hay pedidos con entrega {date === today ? "hoy" : "mañana"}.</p>
      ) : (
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm text-ink-2">
            <b className="tabular text-ink">{orders.length}</b> {orders.length === 1 ? "pedido" : "pedidos"} · <b className="tabular text-ink">{fmtMoney0(total)}</b>
            {unconfirmed > 0 && (
              <>
                {" "}
                ·{" "}
                <Link href={`/admin/pedidos/?entrega=${date === today ? "hoy" : "manana"}`} className="font-medium text-warn hover:underline">
                  {unconfirmed} sin confirmar
                </Link>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/admin/pedidos/?entrega=${date === today ? "hoy" : "manana"}`} className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-surface-2">
              Ver pedidos
            </Link>
            {ready.length > 0 && (
              <>
                <Link href={`/imprimir/?tipo=preparacion&ids=${ids}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-surface-2">
                  <ClipboardCheck className="h-3.5 w-3.5" /> Preparación
                </Link>
                <Link href={`/imprimir/?tipo=reparto&ids=${ids}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-[13px] font-medium text-ink-2 hover:bg-surface-2">
                  <Truck className="h-3.5 w-3.5" /> Hoja de reparto
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
