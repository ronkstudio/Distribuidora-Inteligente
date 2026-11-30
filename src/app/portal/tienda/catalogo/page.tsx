"use client";

import { PackageSearch } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ProductCard } from "@/components/portal/ProductCard";
import { usePortal } from "@/components/portal/PortalContext";
import { EmptyState, SearchInput, cx } from "@/components/ui/primitives";
import { norm } from "@/lib/utils/id";

function Catalog() {
  const { view } = usePortal();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [cat, setCat] = useState(sp.get("cat") ?? "");
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const items = useMemo(() => {
    const terms = norm(q).split(" ").filter(Boolean);
    return view.products
      .filter((p) => !cat || p.categoryId === cat)
      .filter((p) => !onlyAvailable || p.availability !== "sin_stock")
      .filter((p) => {
        if (!terms.length) return true;
        const hay = norm(`${p.name} ${p.brand} ${p.size} ${p.keywords.join(" ")}`);
        return terms.every((t) => hay.includes(t) || hay.includes(t.replace(/s$/, "")));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [view.products, q, cat, onlyAvailable]);

  return (
    <>
      <h1 className="mb-4 text-xl font-semibold">Catálogo</h1>
      <div className="sticky top-14 z-20 -mx-4 mb-4 space-y-3 border-b border-line bg-surface-2/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar por producto o marca" />
        <div className="scroll-thin -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          <button onClick={() => setCat("")} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-[13px]", !cat ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2")}>
            Todo
          </button>
          {view.categories.map((c) => (
            <button key={c.id} onClick={() => setCat(cat === c.id ? "" : c.id)} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-[13px]", cat === c.id ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2")}>
              {c.name}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
          Solo productos con stock
        </label>
      </div>
      <p className="mb-3 text-[13px] text-ink-3">{items.length} {items.length === 1 ? "producto" : "productos"} · precios de tu lista</p>
      {items.length === 0 ? (
        <EmptyState icon={<PackageSearch className="h-5 w-5" />} title="No encontramos productos" description="Probá con otra palabra o elegí otra categoría." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Catalog />
    </Suspense>
  );
}
