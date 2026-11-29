"use client";

import { ClipboardCheck, FileText, Truck, X } from "lucide-react";
import Link from "next/link";
import { useConfirm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { STATUS_LABEL } from "@/lib/domain/constants";
import type { OrderStatus } from "@/lib/domain/types";
import { baseUnitsByProduct, stockShortages } from "@/lib/services/inventory";
import { bulkChangeStatus, bulkPreview, bulkTargets } from "@/lib/services/operations";
import { useStore } from "@/lib/store/StoreProvider";
import { orderCode } from "@/lib/utils/format";
import { Button, Select } from "./ui/primitives";

const LINK = "inline-flex h-8 items-center gap-1.5 rounded-md border border-white/20 px-2.5 text-[13px] font-medium text-white hover:bg-white/10";

/** Barra de acciones para los pedidos seleccionados en la lista. */
export function BulkOrderBar({ ids, onClear }: { ids: string[]; onClear: () => void }) {
  const { db, mutate } = useStore();
  const confirm = useConfirm();
  const toast = useToast();
  const targets = bulkTargets(db, ids);
  const q = encodeURIComponent(ids.join(","));

  const apply = async (to: OrderStatus) => {
    const { ok, skip } = bulkPreview(db, ids, to);
    if (!ok.length) return;
    // Faltantes de stock al reservar o entregar el conjunto (sumando todos los pedidos).
    const reserving = (to === "en_preparacion" || to === "entregado") && db.settings.orders.autoReserveOnPreparation;
    const needsStock = ok.filter((o) => (to === "entregado" ? o.stockState !== "deducted" : reserving && o.stockState === "none"));
    const own = needsStock.filter((o) => o.stockState === "reserved");
    const shortages = needsStock.length
      ? stockShortages(
          db,
          needsStock.flatMap((o) => o.items),
        ).map((s) => ({ ...s, available: s.available + own.reduce((n, o) => n + (baseUnitsByProduct(o.items).get(s.productId) ?? 0), 0) }))
         .filter((s) => s.required > s.available)
      : [];
    const yes = await confirm({
      title: `Pasar ${ok.length} ${ok.length === 1 ? "pedido" : "pedidos"} a "${STATUS_LABEL[to]}"`,
      danger: to === "cancelado",
      confirmLabel: to === "cancelado" ? "Cancelar pedidos" : "Aplicar",
      cancelLabel: "Volver",
      message: (
        <div className="space-y-3">
          <p>{ok.map((o) => orderCode(o.number)).join(", ")}</p>
          {to === "entregado" && <p className="font-medium text-ink">Se descontará el stock definitivamente. No se puede deshacer.</p>}
          {to === "en_preparacion" && reserving && <p>Se reservará el stock de cada pedido.</p>}
          {to === "cancelado" && <p>Se liberará el stock reservado de los pedidos que lo tengan.</p>}
          {shortages.length > 0 && (
            <div className="rounded-md border border-warn-line bg-warn-soft p-3 text-[13px]">
              <p className="mb-1 font-medium text-ink">Stock insuficiente para el conjunto:</p>
              <ul className="space-y-0.5">
                {shortages.map((s) => (
                  <li key={s.productId}>
                    {s.name}: se necesitan {s.required} {s.unit}, hay {s.available}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {skip.length > 0 && (
            <p className="text-[13px] text-ink-3">
              Se omiten {skip.length} que no admiten este cambio: {skip.map((o) => `${orderCode(o.number)} (${STATUS_LABEL[o.status]})`).join(", ")}.
            </p>
          )}
        </div>
      ),
    });
    if (!yes) return;
    const r = mutate((d) => bulkChangeStatus(d, ok.map((o) => o.id), to));
    if (!r) return;
    if (r.applied.length) toast.success(`${r.applied.length} ${r.applied.length === 1 ? "pedido actualizado" : "pedidos actualizados"} a "${STATUS_LABEL[to]}"`);
    if (r.skipped.length) toast.error(`No se actualizaron: ${r.skipped.map((s) => `${s.code} (${s.reason})`).join("; ")}`);
    onClear();
  };

  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-30 px-3 pb-3 lg:left-64">
      <div className="animate-toast mx-auto flex max-w-[1320px] flex-wrap items-center gap-2 rounded-xl bg-navy px-3 py-2.5 text-white shadow-lg sm:px-4">
        <span className="mr-1 text-sm font-semibold">
          {ids.length} {ids.length === 1 ? "seleccionado" : "seleccionados"}
        </span>
        {targets.length > 0 && (
          <Select
            value=""
            onChange={(e) => e.target.value && apply(e.target.value as OrderStatus)}
            className="!h-8 !w-auto !border-white/20 !bg-navy-2 !text-[13px] !text-white"
            aria-label="Cambiar estado de los seleccionados"
          >
            <option value="">Cambiar estado…</option>
            {targets.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        )}
        <Link href={`/imprimir?tipo=preparacion&ids=${q}`} className={LINK}>
          <ClipboardCheck className="h-3.5 w-3.5" /> Hoja de preparación
        </Link>
        <Link href={`/imprimir?tipo=reparto&ids=${q}`} className={LINK}>
          <Truck className="h-3.5 w-3.5" /> Hoja de reparto
        </Link>
        <Link href={`/imprimir?tipo=remito&ids=${q}`} className={LINK}>
          <FileText className="h-3.5 w-3.5" /> Remitos
        </Link>
        <Button size="sm" variant="ghost" onClick={onClear} className="ml-auto !text-white/80 hover:!bg-white/10" icon={<X className="h-3.5 w-3.5" />}>
          Quitar selección
        </Button>
      </div>
    </div>
  );
}
