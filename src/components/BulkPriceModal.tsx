"use client";

import { ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { applyBulkPrices, previewBulkPrices, type BulkPriceInput } from "@/lib/services/pricing";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtMoney } from "@/lib/utils/format";
import { Button, Field, Input, Select, cx } from "./ui/primitives";

type Scope = "visibles" | "todos" | `cat:${string}` | `marca:${string}`;

/**
 * Aumento (o rebaja) porcentual de precios para muchos productos a la vez.
 * Pensado para actualizaciones por inflación o listas nuevas de proveedores.
 */
export function BulkPriceModal({ visibleIds, onClose }: { visibleIds: string[]; onClose: () => void }) {
  const { db, mutate } = useStore();
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>(visibleIds.length && visibleIds.length < db.products.length ? "visibles" : "todos");
  const [pct, setPct] = useState<number | "">("");
  const [roundTo, setRoundTo] = useState<BulkPriceInput["roundTo"]>(10);
  const [includeListPrices, setIncludeListPrices] = useState(true);
  const [includeCost, setIncludeCost] = useState(false);
  const [mode, setMode] = useState<"porcentaje" | "recargo">("porcentaje");
  const markup = mode === "recargo";

  const brands = useMemo(() => [...new Set(db.products.filter((p) => p.active && p.brand).map((p) => p.brand))].sort(), [db.products]);
  const productIds = useMemo(() => {
    const active = db.products.filter((p) => p.active);
    if (scope === "visibles") return visibleIds;
    if (scope === "todos") return active.map((p) => p.id);
    if (scope.startsWith("cat:")) return active.filter((p) => p.categoryId === scope.slice(4)).map((p) => p.id);
    return active.filter((p) => p.brand === scope.slice(6)).map((p) => p.id);
  }, [db.products, scope, visibleIds]);

  const input: BulkPriceInput = { productIds, pct: Number(pct) || 0, roundTo, includeListPrices, includeCost: includeCost && !markup, mode };
  const preview = useMemo(() => (pct === "" ? [] : previewBulkPrices(db, input)), [db, pct, productIds, roundTo, includeCost, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const listCount = preview.reduce((n, r) => n + r.listPrices, 0);
  const withoutCost = markup ? productIds.filter((id) => !(db.products.find((p) => p.id === id)?.cost ?? 0)).length : 0;
  const count = markup ? productIds.length - withoutCost : productIds.length;
  const valid = Number(pct) !== 0 && Number(pct) > (markup ? 0 : -90) && Number(pct) <= 300 && count > 0;

  const apply = async () => {
    if (!valid) return;
    const ok = await confirm({
      title: markup ? `Precio = costo + ${pct} % en ${count} productos` : `Aplicar ${Number(pct) > 0 ? "+" : ""}${pct} % a ${count} productos`,
      message: "Los pedidos ya cargados conservan su precio. Los pedidos nuevos, el portal y las listas usan el precio actualizado. Queda registrado en el historial de precios.",
      confirmLabel: "Actualizar precios",
    });
    if (!ok) return;
    const r = mutate((d) => applyBulkPrices(d, input));
    if (r) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Actualizar precios en bloque"
      description="Para aumentos por inflación o cambios de lista de un proveedor."
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={apply} disabled={!valid}>
            Actualizar {count} productos
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cómo calcular el precio">
          {(
            [
              ["porcentaje", "Subir o bajar un %", "Sobre el precio actual (inflación, lista nueva)"],
              ["recargo", "Costo + recargo", "Precio = costo + % (si cargaste costos nuevos)"],
            ] as const
          ).map(([v, l, h]) => (
            <button
              key={v}
              role="radio"
              aria-checked={mode === v}
              onClick={() => setMode(v)}
              className={cx("rounded-lg border px-3 py-2 text-left", mode === v ? "border-accent bg-accent-soft" : "border-line hover:bg-surface-2")}
            >
              <span className={cx("block text-sm font-medium", mode === v ? "text-accent" : "text-ink")}>{l}</span>
              <span className="block text-[12px] text-ink-3">{h}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
          <Field label="Productos">
            <Select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
              {visibleIds.length > 0 && visibleIds.length < db.products.length && <option value="visibles">Los {visibleIds.length} que estoy viendo (filtro actual)</option>}
              <option value="todos">Todos los activos</option>
              <optgroup label="Categoría">
                {db.categories.map((c) => (
                  <option key={c.id} value={`cat:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Marca">
                {brands.map((b) => (
                  <option key={b} value={`marca:${b}`}>
                    {b}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>
          <Field label={markup ? "Recargo sobre costo" : "Porcentaje"} hint={markup ? "Ej.: 30 = costo + 30 %" : "Negativo para rebajar"}>
            <div className="relative">
              <Input type="number" step="0.5" value={pct} onChange={(e) => setPct(e.target.value === "" ? "" : Number(e.target.value))} placeholder="Ej.: 8" autoFocus className="pr-7" />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-ink-4">%</span>
            </div>
          </Field>
          <Field label="Redondeo">
            <Select value={roundTo} onChange={(e) => setRoundTo(Number(e.target.value) as BulkPriceInput["roundTo"])}>
              <option value={0}>Sin redondeo</option>
              <option value={1}>A $1</option>
              <option value={10}>A $10</option>
              <option value={50}>A $50</option>
              <option value={100}>A $100</option>
            </Select>
          </Field>
        </div>
        <div className="space-y-2 text-[13px] text-ink-2">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={includeListPrices} onChange={(e) => setIncludeListPrices(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            <span>
              Aplicar también a los precios fijados a mano en listas{listCount ? ` (${listCount})` : ""}. <span className="text-ink-3">Las listas con ajuste porcentual se actualizan solas.</span>
            </span>
          </label>
          {!markup && (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={includeCost} onChange={(e) => setIncludeCost(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
              <span>
                Actualizar también el costo <span className="text-ink-3">(si el aumento viene del proveedor, para no perder margen en los reportes)</span>
              </span>
            </label>
          )}
          {withoutCost > 0 && <p className="text-[12px] text-warn">{withoutCost} productos sin costo cargado quedan como están.</p>}
        </div>

        {preview.length > 0 && (
          <div className="rounded-lg border border-line">
            <p className="border-b border-line-2 bg-surface-2 px-3 py-2 text-[12px] font-medium text-ink-3">Vista previa · precio por unidad base y margen resultante</p>
            <ul className="scroll-thin max-h-60 divide-y divide-line-2 overflow-y-auto text-[13px]">
              {preview.map((r) => (
                <li key={r.product.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">
                    {r.product.name} <span className="text-ink-3">{r.product.size}</span>
                  </span>
                  <span className="tabular text-ink-3">{fmtMoney(r.oldPrice)}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-ink-4" />
                  <span className={cx("tabular w-24 text-right font-medium", r.newPrice > r.oldPrice ? "text-ink" : "text-ok")}>{fmtMoney(r.newPrice)}</span>
                  {r.oldCost > 0 && <span className={cx("tabular w-14 text-right text-[12px]", r.margin < 0.1 ? "text-bad" : "text-ink-3")}>{Math.round(r.margin * 100)} %</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
