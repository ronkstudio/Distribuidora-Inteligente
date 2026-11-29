"use client";

import { Check, Minus, Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";
import type { PortalProduct } from "@/lib/services/portal";
import { fmtMoney } from "@/lib/utils/format";
import { ProductThumb } from "../domain";
import { cx } from "../ui/primitives";
import { usePortal } from "./PortalContext";

export function AvailabilityLabel({ a }: { a: string }) {
  if (a === "sin_stock") return <span className="text-[12px] font-medium text-bad">Sin stock</span>;
  if (a === "ultimas") return <span className="text-[12px] font-medium text-warn">Últimas unidades</span>;
  return <span className="text-[12px] font-medium text-ok">Disponible</span>;
}

export function Stepper({ value, onChange, min = 1, size = "md" }: { value: number; onChange: (n: number) => void; min?: number; size?: "sm" | "md" }) {
  const h = size === "sm" ? "h-8" : "h-10";
  return (
    <div className={cx("flex items-center overflow-hidden rounded-lg border border-line bg-surface", h)}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} className="flex h-full w-9 items-center justify-center text-ink-2 hover:bg-surface-3 disabled:opacity-40" disabled={value <= min} aria-label="Restar">
        <Minus className="h-4 w-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        value={value}
        min={min}
        onChange={(e) => onChange(Math.max(min, Math.floor(Number(e.target.value) || min)))}
        className="tabular h-full w-11 border-x border-line text-center text-sm font-medium focus:outline-none"
        aria-label="Cantidad"
      />
      <button type="button" onClick={() => onChange(value + 1)} className="flex h-full w-9 items-center justify-center text-ink-2 hover:bg-surface-3" aria-label="Sumar">
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ProductCard({ p }: { p: PortalProduct }) {
  const { add, cart } = usePortal();
  const [presId, setPresId] = useState(p.presentations.find((x) => x.factor === 1)?.id ?? p.presentations[0].id);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const pres = p.presentations.find((x) => x.id === presId)!;
  const inCart = cart.filter((l) => l.productId === p.id).reduce((s, l) => s + l.quantity, 0);
  const out = p.availability === "sin_stock";

  return (
    <div className="flex flex-col rounded-xl border border-line bg-surface p-3">
      <div className="flex gap-3 sm:flex-col">
        <ProductThumb product={p} size={72} className="sm:!h-28 sm:!w-full" />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm leading-snug font-medium text-ink">{p.name}</p>
          <p className="text-[12px] text-ink-3">
            {p.brand}
            {p.size && ` · ${p.size}`}
          </p>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="tabular text-base font-semibold">{fmtMoney(pres.price)}</span>
            <AvailabilityLabel a={p.availability} />
          </div>
          {pres.factor > 1 && <p className="tabular text-[11px] text-ink-3">{fmtMoney(pres.price / pres.factor)} por {p.baseUnit}</p>}
        </div>
      </div>
      {p.presentations.length > 1 && (
        <div className="mt-3 flex gap-1 rounded-lg bg-surface-3 p-0.5" role="radiogroup" aria-label="Presentación">
          {p.presentations.map((x) => (
            <button
              key={x.id}
              role="radio"
              aria-checked={x.id === presId}
              onClick={() => setPresId(x.id)}
              className={cx("flex-1 rounded-md px-2 py-1 text-[12px] font-medium", x.id === presId ? "bg-surface text-ink shadow-sm" : "text-ink-3")}
            >
              {x.name}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <Stepper value={qty} onChange={setQty} />
        <button
          disabled={out}
          onClick={() => {
            add(p.id, presId, qty);
            setAdded(true);
            setQty(1);
            setTimeout(() => setAdded(false), 1400);
          }}
          className={cx(
            "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors disabled:bg-surface-3 disabled:text-ink-4",
            added ? "bg-ok text-white" : "bg-accent text-white hover:bg-accent-hover",
          )}
        >
          {added ? <Check className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          {out ? "Sin stock" : added ? "Agregado" : "Agregar"}
        </button>
      </div>
      {inCart > 0 && <p className="mt-1.5 text-center text-[11px] text-accent">{inCart} en el carrito</p>}
    </div>
  );
}
