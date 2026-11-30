"use client";

import { AlertCircle, AlertTriangle, CheckCircle2, HelpCircle, RotateCcw, Trash2 } from "lucide-react";
import { useMemo } from "react";
import type { ID, Order, Product } from "@/lib/domain/types";
import type { DraftItem } from "@/lib/services/orders";
import { priceForClient, itemSubtotal } from "@/lib/services/pricing";
import { checkItems, type ItemWarning } from "@/lib/services/validation";
import { useDb } from "@/lib/store/StoreProvider";
import { fmtMoney, round2, unitPlural } from "@/lib/utils/format";
import { uid } from "@/lib/utils/id";
import { ProductThumb } from "./domain";
import { ProductPicker } from "./ProductPicker";
import { Badge, cx } from "./ui/primitives";

export function useDraftWarnings(clientId: ID | null, items: DraftItem[], order?: Order, frozenPrices?: Record<string, number>) {
  const db = useDb();
  return useMemo(
    () =>
      checkItems(
        db,
        clientId,
        items.map((i) => ({
          productId: i.productId,
          presentationId: i.presentationId,
          quantity: i.quantity,
          unitPrice: typeof i.unitPrice === "number" && frozenPrices?.[i.key] !== i.unitPrice ? i.unitPrice : undefined,
        })),
        { order },
      ),
    [db, clientId, items, order, frozenPrices],
  );
}

export function draftTotals(db: ReturnType<typeof useDb>, clientId: ID | null, items: DraftItem[], discountPct = 0) {
  const subtotal = round2(
    items.reduce((s, i) => {
      if (!i.productId || !i.presentationId) return s;
      const price = typeof i.unitPrice === "number" ? i.unitPrice : priceForClient(db, clientId, i.productId, i.presentationId);
      return s + itemSubtotal({ quantity: i.quantity || 0, unitPrice: price });
    }, 0),
  );
  const discount = round2((subtotal * discountPct) / 100);
  return { subtotal, discount, total: round2(subtotal - discount) };
}

export function OrderItemsEditor({
  clientId,
  items,
  onChange,
  allowPriceEdit,
  order,
  frozenPrices,
  showSource,
}: {
  clientId: ID | null;
  items: DraftItem[];
  onChange: (items: DraftItem[]) => void;
  allowPriceEdit: boolean;
  order?: Order;
  frozenPrices?: Record<string, number>;
  /** Muestra el texto original y el estado de identificación (carga por texto). */
  showSource?: boolean;
}) {
  const db = useDb();
  const warnings = useDraftWarnings(clientId, items, order, frozenPrices);
  const byIndex = useMemo(() => {
    const m = new Map<number, ItemWarning[]>();
    warnings.forEach((w) => m.set(w.index, [...(m.get(w.index) ?? []), w]));
    return m;
  }, [warnings]);

  const update = (key: string, patch: Partial<DraftItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const remove = (key: string) => onChange(items.filter((i) => i.key !== key));

  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,1fr)_132px_76px_112px_100px_32px] gap-3 border-b border-line-2 px-4 pb-2 text-[12px] font-medium text-ink-3 md:grid">
        <span>Producto</span>
        <span>Presentación</span>
        <span className="text-right">Cantidad</span>
        <span className="text-right">Precio unit.</span>
        <span className="text-right">Subtotal</span>
        <span />
      </div>
      {items.length === 0 && <p className="px-4 py-8 text-center text-sm text-ink-3">Todavía no hay productos. Buscalos abajo para agregarlos.</p>}
      <ul className="divide-y divide-line-2">
        {items.map((it, index) => {
          const p = it.productId ? db.products.find((x) => x.id === it.productId) : undefined;
          const pres = p?.presentations.find((x) => x.id === it.presentationId);
          const list = p && pres ? priceForClient(db, clientId, p.id, pres.id) : 0;
          const frozen = frozenPrices?.[it.key];
          const effective = typeof it.unitPrice === "number" ? it.unitPrice : list;
          const ws = byIndex.get(index) ?? [];
          const hasError = ws.some((w) => w.level === "error");
          return (
            <li key={it.key} className={cx("px-4 py-3", hasError && "bg-bad-soft/40", !hasError && ws.length > 0 && "bg-warn-soft/40")}>
              {showSource && it.raw && (
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
                  <MatchBadge status={it.matchStatus} />
                  <span className="text-ink-3">
                    Texto: <span className="font-mono text-ink-2">“{it.raw}”</span>
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 items-center gap-3 md:grid-cols-[minmax(0,1fr)_132px_76px_112px_100px_32px]">
                <div className="col-span-2 min-w-0 md:col-span-1">
                  {p ? (
                    <div className="flex items-center gap-3">
                      <ProductThumb product={p} size={36} />
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-sm leading-snug font-medium text-ink">
                          {p.name} <span className="font-normal text-ink-3">{p.size}</span>
                        </p>
                        <p className="truncate text-[12px] text-ink-3">
                          {p.brand} · {p.sku}
                          {(it.matchStatus === "revisar" || showSource) && (
                            <button className="ml-2 font-medium text-accent hover:underline" onClick={() => update(it.key, { productId: null, presentationId: null, unitPrice: undefined, matchStatus: "pendiente" })}>
                              Cambiar
                            </button>
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <ProductPicker
                        clientId={clientId}
                        preferIds={it.candidates}
                        placeholder="Identificar producto…"
                        onSelect={(np) => update(it.key, { productId: np.id, presentationId: defaultPres(np, it.presentationHint), unitPrice: undefined, matchStatus: "identificado" })}
                      />
                      {it.candidates && it.candidates.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {it.candidates.slice(0, 3).map((cid) => {
                            const c = db.products.find((x) => x.id === cid);
                            if (!c) return null;
                            return (
                              <button
                                key={cid}
                                onClick={() => update(it.key, { productId: c.id, presentationId: defaultPres(c, it.presentationHint), unitPrice: undefined, matchStatus: "identificado" })}
                                className="rounded-full border border-line bg-surface px-2 py-0.5 text-[12px] text-ink-2 hover:border-accent-line hover:text-accent"
                              >
                                {c.name} {c.size}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <label className="col-span-2 md:col-span-1">
                  <span className="mb-1 block text-[11px] text-ink-3 md:hidden">Presentación</span>
                  <select
                    disabled={!p}
                    value={it.presentationId ?? ""}
                    onChange={(e) => update(it.key, { presentationId: e.target.value, unitPrice: undefined })}
                    className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm disabled:bg-surface-3 focus:border-accent focus:outline-none"
                    aria-label="Presentación"
                  >
                    {!p && <option value="">—</option>}
                    {p?.presentations.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                        {x.factor > 1 ? ` (${x.factor} ${unitPlural(x.factor, p.baseUnit)})` : ""}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span className="mb-1 block text-[11px] text-ink-3 md:hidden">Cantidad</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={Number.isFinite(it.quantity) ? it.quantity : ""}
                    onChange={(e) => update(it.key, { quantity: e.target.value === "" ? 0 : Number(e.target.value) })}
                    className={cx(
                      "tabular h-9 w-full rounded-md border bg-surface px-2 text-right text-sm focus:border-accent focus:outline-none",
                      !(it.quantity > 0) ? "border-bad" : "border-line",
                    )}
                    aria-label="Cantidad"
                  />
                </label>

                <label>
                  <span className="mb-1 block text-[11px] text-ink-3 md:hidden">Precio unit.</span>
                  {allowPriceEdit && p ? (
                    <div className="relative">
                      <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[12px] text-ink-4">$</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={effective}
                        onChange={(e) => update(it.key, { unitPrice: e.target.value === "" ? 0 : Number(e.target.value) })}
                        className={cx(
                          "tabular h-9 w-full rounded-md border bg-surface pr-2 pl-5 text-right text-sm focus:border-accent focus:outline-none",
                          Math.abs(effective - (frozen ?? list)) > 0.009 ? "border-warn-line bg-warn-soft/50" : "border-line",
                        )}
                        aria-label="Precio unitario"
                      />
                    </div>
                  ) : (
                    <p className="tabular h-9 pt-2 text-right text-sm">{p ? fmtMoney(effective) : "—"}</p>
                  )}
                  {p && typeof it.unitPrice === "number" && Math.abs(it.unitPrice - (frozen ?? list)) > 0.009 && (
                    <button onClick={() => update(it.key, { unitPrice: frozen })} className="mt-0.5 flex w-full items-center justify-end gap-1 text-[11px] text-accent hover:underline">
                      <RotateCcw className="h-3 w-3" /> {frozen !== undefined ? "Precio original" : `Lista: ${fmtMoney(list)}`}
                    </button>
                  )}
                </label>

                <div className="text-right">
                  <span className="mb-1 block text-[11px] text-ink-3 md:hidden">Subtotal</span>
                  <p className="tabular text-sm font-semibold">{p ? fmtMoney(itemSubtotal({ quantity: it.quantity || 0, unitPrice: effective })) : "—"}</p>
                  {pres && pres.factor > 1 && it.quantity > 0 && (
                    <p className="tabular text-[11px] text-ink-4">
                      = {it.quantity * pres.factor} {p ? unitPlural(it.quantity * pres.factor, p.baseUnit) : ""}
                    </p>
                  )}
                </div>

                <div className="flex justify-end">
                  <button onClick={() => remove(it.key)} className="rounded-md p-2 text-ink-4 hover:bg-bad-soft hover:text-bad" aria-label="Quitar producto" title="Quitar producto">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {(ws.length > 0 || it.note) && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {it.note && <Badge tone="slate">{it.note}</Badge>}
                  {ws.map((w, k) => (
                    <Badge key={k} tone={w.level === "error" ? "red" : "orange"}>
                      {w.level === "error" ? <AlertCircle className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                      {w.message}
                    </Badge>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line-2 px-4 py-3">
        <ProductPicker
          clientId={clientId}
          placeholder="Agregar producto: buscá por nombre, marca o código y presioná Enter"
          onSelect={(np) =>
            onChange([
              ...items,
              { key: uid("d"), productId: np.id, presentationId: (np.presentations.find((x) => x.factor === 1) ?? np.presentations[0]).id, quantity: 1, matchStatus: "identificado" },
            ])
          }
        />
      </div>
    </div>
  );
}

function MatchBadge({ status }: { status?: DraftItem["matchStatus"] }) {
  if (status === "identificado")
    return (
      <Badge tone="green">
        <CheckCircle2 className="h-3 w-3" /> Identificado
      </Badge>
    );
  if (status === "revisar")
    return (
      <Badge tone="orange">
        <HelpCircle className="h-3 w-3" /> Revisar
      </Badge>
    );
  return (
    <Badge tone="red">
      <AlertCircle className="h-3 w-3" /> Pendiente de identificación
    </Badge>
  );
}

/** Presentación por defecto al identificar un producto: respeta "caja/pack" si el texto lo indicaba. */
function defaultPres(p: Product, hint?: "box" | "unit") {
  if (hint === "box") {
    const box = p.presentations.find((x) => x.factor > 1);
    if (box) return box.id;
  }
  return (p.presentations.find((x) => x.factor === 1) ?? p.presentations[0]).id;
}
