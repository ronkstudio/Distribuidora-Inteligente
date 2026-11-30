"use client";

import { History, MoreHorizontal, Package, Pencil, Plus, Power, Percent, Trash2, FileSpreadsheet } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ProductThumb, StockBadge, StockText } from "@/components/domain";
import { ProductForm } from "@/components/ProductForm";
import { BulkPriceModal } from "@/components/BulkPriceModal";
import { ImportProductsModal } from "@/components/ImportProductsModal";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput, Select, cx } from "@/components/ui/primitives";
import type { Product } from "@/lib/domain/types";
import { deleteProduct, setProductActive } from "@/lib/services/catalog";
import { available } from "@/lib/services/inventory";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtDateTime, fmtMoney } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";

function ProductsPage() {
  const { db, mutate } = useStore();
  const sp = useSearchParams();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [state, setState] = useState("activos");
  const [sort, setSort] = useState("nombre");
  const [form, setForm] = useState<{ open: boolean; product?: Product }>({ open: sp.get("nuevo") === "1" });
  const [historyOf, setHistoryOf] = useState<Product | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [bulkPrice, setBulkPrice] = useState(false);
  const [importing, setImporting] = useState(sp.get("importar") === "1");
  const showCost = db.settings.display.showCostInProducts;
  const catName = (id: string) => db.categories.find((c) => c.id === id)?.name ?? "—";

  const rows = useMemo(() => {
    const terms = norm(q).split(" ").filter(Boolean);
    const list = db.products.filter((p) => {
      if (cat && p.categoryId !== cat) return false;
      if (state === "activos" && !p.active) return false;
      if (state === "inactivos" && p.active) return false;
      if (terms.length) {
        const hay = norm(`${p.name} ${p.brand} ${p.sku} ${p.size}`);
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sort === "precio_asc") return a.price - b.price;
      if (sort === "precio_desc") return b.price - a.price;
      if (sort === "stock_asc") return available(a) - available(b);
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [db.products, q, cat, state, sort]);

  const remove = async (p: Product) => {
    const used = db.orders.some((o) => o.items.some((i) => i.productId === p.id));
    if (used) {
      const ok = await confirm({ title: "No se puede eliminar", message: `"${p.name}" tiene pedidos asociados. ¿Querés desactivarlo? Dejará de mostrarse en el portal y en la carga de pedidos.`, confirmLabel: "Desactivar" });
      if (ok) mutate((d) => setProductActive(d, p.id, false), "Producto desactivado");
      return;
    }
    const ok = await confirm({ title: `¿Eliminar ${p.name}?`, message: "Se borrará del catálogo de forma definitiva.", confirmLabel: "Eliminar", danger: true });
    if (ok) mutate((d) => deleteProduct(d, p.id), "Producto eliminado");
  };

  const Actions = ({ p }: { p: Product }) => (
    <div className="relative">
      <button onClick={() => setMenu(menu === p.id ? null : p.id)} className="rounded-md p-1.5 text-ink-3 hover:bg-surface-3" aria-label="Acciones">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menu === p.id && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
          <div className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-line bg-surface py-1 text-sm shadow-[var(--shadow-pop)]">
            {[
              { icon: Pencil, label: "Editar", fn: () => setForm({ open: true, product: p }) },
              { icon: History, label: "Historial de precios", fn: () => setHistoryOf(p) },
              { icon: Power, label: p.active ? "Desactivar" : "Reactivar", fn: () => mutate((d) => setProductActive(d, p.id, !p.active), p.active ? "Producto desactivado" : "Producto reactivado") },
              { icon: Trash2, label: "Eliminar", fn: () => remove(p), danger: true },
            ].map((a) => (
              <button
                key={a.label}
                onClick={() => {
                  setMenu(null);
                  a.fn();
                }}
                className={cx("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2", a.danger ? "text-bad" : "text-ink-2")}
              >
                <a.icon className="h-4 w-4" /> {a.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  const priceHistory = historyOf ? db.priceChanges.filter((c) => c.productId === historyOf.id) : [];

  return (
    <>
      <PageHeader
        title="Productos"
        description={`${db.products.filter((p) => p.active).length} activos · ${db.categories.length} categorías`}
        actions={
          <>
            <Button icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => setImporting(true)}>
              Importar / exportar
            </Button>
            <Button icon={<Percent className="h-4 w-4" />} onClick={() => setBulkPrice(true)}>
              Actualizar precios
            </Button>
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
              Nuevo producto
            </Button>
          </>
        }
      />
      <div className="scroll-thin -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <button onClick={() => setCat("")} className={cx("shrink-0 rounded-full border px-3 py-1 text-[13px]", !cat ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2 hover:bg-surface-3")}>
          Todas
        </button>
        {db.categories.map((c) => (
          <button key={c.id} onClick={() => setCat(cat === c.id ? "" : c.id)} className={cx("shrink-0 rounded-full border px-3 py-1 text-[13px]", cat === c.id ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2 hover:bg-surface-3")}>
            {c.name} <span className="opacity-60">{db.products.filter((p) => p.categoryId === c.id && p.active).length}</span>
          </button>
        ))}
      </div>
      <Card padded={false}>
        <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-[1fr_180px_200px]">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por nombre, marca o código" />
          <Select value={state} onChange={(e) => setState(e.target.value)} aria-label="Estado">
            <option value="activos">Activos</option>
            <option value="inactivos">Inactivos</option>
            <option value="todos">Todos</option>
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
            <option value="nombre">Ordenar: nombre</option>
            <option value="precio_asc">Precio: menor a mayor</option>
            <option value="precio_desc">Precio: mayor a menor</option>
            <option value="stock_asc">Stock: menor primero</option>
          </Select>
        </div>
        {rows.length === 0 ? (
          db.products.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title="Todavía no cargaste productos"
              description="Importá tu catálogo desde una planilla de Excel (lo más rápido) o cargalos de a uno."
              action={
                <Button variant="primary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => setImporting(true)}>
                  Importar desde planilla
                </Button>
              }
            />
          ) : (
            <EmptyState icon={<Package className="h-5 w-5" />} title="No hay productos con esos filtros" description="Cambiá los filtros o creá un producto nuevo." />
          )
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">Producto</th>
                    <th className="px-3 py-2.5 font-medium">Código</th>
                    <th className="px-3 py-2.5 font-medium">Categoría</th>
                    <th className="px-3 py-2.5 font-medium">Presentaciones</th>
                    <th className="px-3 py-2.5 text-right font-medium">Precio base</th>
                    {showCost && <th className="px-3 py-2.5 text-right font-medium">Costo</th>}
                    <th className="px-3 py-2.5 text-right font-medium">Disponible</th>
                    <th className="px-3 py-2.5 font-medium">Estado</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className={cx("border-b border-line-2 last:border-0 hover:bg-surface-2", !p.active && "opacity-60")}>
                      <td className="px-4 py-2.5">
                        <button onClick={() => setForm({ open: true, product: p })} className="flex items-center gap-3 text-left">
                          <ProductThumb product={p} size={36} />
                          <span>
                            <span className="block font-medium text-ink hover:text-accent">{p.name}</span>
                            <span className="block text-[12px] text-ink-3">
                              {p.brand} {p.size && `· ${p.size}`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[12px] text-ink-2">{p.sku}</td>
                      <td className="px-3 py-2.5 text-ink-2">{catName(p.categoryId)}</td>
                      <td className="px-3 py-2.5 text-[12px] text-ink-3">{p.presentations.map((x) => x.name).join(" · ")}</td>
                      <td className="tabular px-3 py-2.5 text-right font-medium">{fmtMoney(p.price)}</td>
                      {showCost && (
                        <td className="tabular px-3 py-2.5 text-right text-ink-3">
                          {fmtMoney(p.cost)}
                          {p.price > 0 && p.cost > 0 && (
                            <span className={cx("block text-[11px] whitespace-nowrap", (p.price - p.cost) / p.price < 0.1 ? "font-medium text-bad" : "text-ink-4")}>margen {Math.round(((p.price - p.cost) / p.price) * 100)} %</span>
                          )}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right">
                        <StockText product={p} />
                      </td>
                      <td className="px-3 py-2.5">{p.active ? <StockBadge product={p} /> : <Badge>Inactivo</Badge>}</td>
                      <td className="px-3 py-2.5 text-right">
                        <Actions p={p} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line-2 lg:hidden">
              {rows.map((p) => (
                <li key={p.id} className={cx("flex items-center gap-3 px-4 py-3", !p.active && "opacity-60")}>
                  <ProductThumb product={p} size={44} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => setForm({ open: true, product: p })}>
                    <p className="truncate text-sm font-medium">
                      {p.name} <span className="font-normal text-ink-3">{p.size}</span>
                    </p>
                    <p className="text-[12px] text-ink-3">
                      {p.sku} · {catName(p.categoryId)}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-[12px]">
                      <span className="tabular font-medium text-ink">{fmtMoney(p.price)}</span>
                      <StockText product={p} />
                    </p>
                  </button>
                  <div className="flex flex-col items-end gap-1">
                    {p.active ? <StockBadge product={p} /> : <Badge>Inactivo</Badge>}
                    <Actions p={p} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {form.open && <ProductForm key={form.product?.id ?? "new"} open onClose={() => setForm({ open: false })} product={form.product} />}

      <Modal open={!!historyOf} onClose={() => setHistoryOf(null)} title={`Historial de precios · ${historyOf?.name ?? ""}`} description="Cambios del precio base y de precios por lista. Los pedidos ya guardados conservan su precio original.">
        {priceHistory.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-3">Sin cambios de precio registrados.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-ink-3">
                <th className="py-2 font-medium">Fecha</th>
                <th className="py-2 font-medium">Lista</th>
                <th className="py-2 text-right font-medium">Anterior</th>
                <th className="py-2 text-right font-medium">Nuevo</th>
              </tr>
            </thead>
            <tbody>
              {priceHistory.map((c) => (
                <tr key={c.id} className="border-b border-line-2">
                  <td className="py-2 text-ink-3">{fmtDateTime(c.at)}</td>
                  <td className="py-2">{c.priceListId ? db.priceLists.find((l) => l.id === c.priceListId)?.name : "Precio base"}</td>
                  <td className="tabular py-2 text-right text-ink-3">{c.oldPrice === null ? "ajuste gral." : fmtMoney(c.oldPrice)}</td>
                  <td className="tabular py-2 text-right font-medium">{c.newPrice === null ? "ajuste gral." : fmtMoney(c.newPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Modal>
      {importing && <ImportProductsModal onClose={() => setImporting(false)} />}
      {bulkPrice && <BulkPriceModal visibleIds={rows.filter((p) => p.active).map((p) => p.id)} onClose={() => setBulkPrice(false)} />}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ProductsPage />
    </Suspense>
  );
}
