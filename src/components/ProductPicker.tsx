"use client";

import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ID, Product } from "@/lib/domain/types";
import { available } from "@/lib/services/inventory";
import { priceForClient } from "@/lib/services/pricing";
import { useDb } from "@/lib/store/StoreProvider";
import { fmtMoney, unitPlural } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";
import { ProductThumb } from "./domain";
import { cx } from "./ui/primitives";

/** Buscador de productos con teclado (↑ ↓ Enter). Muestra precio del cliente y stock. */
export function ProductPicker({
  clientId,
  onSelect,
  placeholder = "Buscar producto por nombre, marca o código…",
  autoFocus,
  className,
  preferIds,
}: {
  clientId: ID | null;
  onSelect: (p: Product) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  /** Productos sugeridos que aparecen primero (candidatos del intérprete). */
  preferIds?: ID[];
}) {
  const db = useDb();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const terms = norm(q).split(" ").filter(Boolean);
    const list = db.products.filter((p) => {
      if (!p.active) return false;
      if (!terms.length) return true;
      const hay = norm(`${p.name} ${p.brand} ${p.sku} ${p.size} ${p.keywords.join(" ")}`);
      return terms.every((t) => hay.includes(t));
    });
    if (preferIds?.length && !terms.length) {
      list.sort((a, b) => (preferIds.includes(b.id) ? 1 : 0) - (preferIds.includes(a.id) ? 1 : 0));
    }
    return list.slice(0, 8);
  }, [db.products, q, preferIds]);

  useEffect(() => {
    const h = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const pick = (p: Product) => {
    onSelect(p);
    setQ("");
    setOpen(false);
    setHi(0);
  };

  return (
    <div ref={wrap} className={cx("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-4" />
      <input
        value={q}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(h + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (results[hi]) pick(results[hi]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        placeholder={placeholder}
        className="h-9 w-full rounded-md border border-line bg-surface pr-3 pl-9 text-sm placeholder:text-ink-4 focus:border-accent focus:ring-3 focus:ring-accent/15 focus:outline-none"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
      />
      {open && (
        <ul className="scroll-thin absolute z-30 mt-1 max-h-80 w-full min-w-[300px] overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-[var(--shadow-pop)]" role="listbox">
          {results.length === 0 && <li className="px-3 py-3 text-[13px] text-ink-3">Sin resultados para “{q}”.</li>}
          {results.map((p, i) => {
            const a = available(p);
            const unit = p.presentations.find((x) => x.factor === 1) ?? p.presentations[0];
            return (
              <li key={p.id} role="option" aria-selected={i === hi}>
                <button
                  type="button"
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(p)}
                  className={cx("flex w-full items-center gap-3 px-3 py-2 text-left", i === hi && "bg-surface-2")}
                >
                  <ProductThumb product={p} size={32} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {p.name} {p.size && <span className="font-normal text-ink-3">{p.size}</span>}
                      {preferIds?.includes(p.id) && <span className="ml-1.5 text-[11px] font-medium text-accent">sugerido</span>}
                    </span>
                    <span className="block truncate text-[12px] text-ink-3">
                      {p.brand} · {p.sku} · {p.presentations.map((x) => x.name).join(" / ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="tabular block text-[13px] font-medium">{fmtMoney(priceForClient(db, clientId, p.id, unit.id))}</span>
                    <span className={cx("tabular block text-[11px]", a <= 0 ? "text-bad" : a <= p.minStock ? "text-warn" : "text-ink-3")}>
                      {a <= 0 ? "Agotado" : `${a} ${unitPlural(a, p.baseUnit)}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
