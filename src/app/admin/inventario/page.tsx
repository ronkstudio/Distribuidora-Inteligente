"use client";

import { ArrowDownToLine, ArrowUpFromLine, Boxes, SlidersHorizontal, Warehouse } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ProductThumb, StockBadge } from "@/components/domain";
import { Modal } from "@/components/ui/Modal";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, SearchInput, Select, Stat, Tabs, Textarea, cx } from "@/components/ui/primitives";
import { MOVEMENT_LABEL } from "@/lib/domain/constants";
import type { MovementType, Product } from "@/lib/domain/types";
import { applyMovement, available, stockLevel } from "@/lib/services/inventory";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtDateTime, fmtMoney0, fmtNum, orderCode } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";

type ManualType = "ingreso" | "egreso" | "ajuste";

function MovementForm({ product, onClose }: { product: Product; onClose: () => void }) {
  const { mutate } = useStore();
  const [type, setType] = useState<ManualType>("ingreso");
  const [qty, setQty] = useState<number | "">("");
  const [counted, setCounted] = useState<number | "">(product.stock);
  const [note, setNote] = useState("");
  const [presId, setPresId] = useState(product.presentations.find((p) => p.factor === 1)?.id ?? product.presentations[0].id);
  const pres = product.presentations.find((p) => p.id === presId)!;
  const units = type === "ajuste" ? Number(counted) - product.stock : Number(qty || 0) * pres.factor;
  const error =
    type === "ajuste"
      ? counted === "" || Number(counted) < 0
        ? "Ingresá el stock contado"
        : units === 0
          ? "El stock contado es igual al actual"
          : !note.trim()
            ? "Indicá el motivo del ajuste"
            : ""
      : !(Number(qty) > 0)
        ? "Ingresá una cantidad mayor a cero"
        : type === "egreso" && units > product.stock
          ? `No podés egresar más que el stock físico (${product.stock})`
          : "";
  const submit = () => {
    if (error) return;
    const r = mutate((d) => applyMovement(d, product.id, type, units, { note: note.trim() || undefined }), "Movimiento registrado");
    if (r !== undefined) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Registrar movimiento"
      description={`${product.name} ${product.size} · stock físico ${product.stock} ${product.baseUnit}, reservado ${product.reserved}`}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={submit} disabled={!!error}>
            Registrar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["ingreso", "Ingreso", ArrowDownToLine],
              ["egreso", "Egreso", ArrowUpFromLine],
              ["ajuste", "Ajuste", SlidersHorizontal],
            ] as const
          ).map(([v, l, Icon]) => (
            <button
              key={v}
              onClick={() => setType(v)}
              className={cx("flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-sm", type === v ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-surface-2")}
            >
              <Icon className="h-4 w-4" />
              {l}
            </button>
          ))}
        </div>
        {type === "ajuste" ? (
          <Field label={`Stock físico contado (${product.baseUnit})`} hint={units ? `Diferencia: ${units > 0 ? "+" : ""}${units}` : undefined}>
            <Input type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value === "" ? "" : Number(e.target.value))} />
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cantidad">
              <Input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value === "" ? "" : Number(e.target.value))} autoFocus />
            </Field>
            <Field label="Presentación" hint={pres.factor > 1 && qty ? `= ${units} ${product.baseUnit}` : undefined}>
              <Select value={presId} onChange={(e) => setPresId(e.target.value)}>
                {product.presentations.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <Field label={type === "ajuste" ? "Motivo" : "Nota (opcional)"} required={type === "ajuste"}>
          <Textarea className="min-h-[60px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === "ingreso" ? "Ej.: compra a proveedor, remito 0001-2345" : type === "egreso" ? "Ej.: rotura, vencimiento" : "Ej.: conteo físico mensual"} />
        </Field>
        {error && (qty !== "" || type === "ajuste") && <p className="text-[13px] text-bad">{error}</p>}
      </div>
    </Modal>
  );
}

function InventoryPage() {
  const db = useStore().db;
  const sp = useSearchParams();
  const [tab, setTab] = useState<"stock" | "movimientos">("stock");
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [level, setLevel] = useState(sp.get("nivel") ?? "");
  const [cat, setCat] = useState("");
  const [moveType, setMoveType] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);

  const rows = useMemo(() => {
    const t = norm(q);
    return db.products
      .filter((p) => p.active)
      .filter((p) => !cat || p.categoryId === cat)
      .filter((p) => !t || norm(`${p.name} ${p.brand} ${p.sku}`).includes(t))
      .filter((p) => {
        const l = stockLevel(p);
        if (level === "alerta") return l !== "ok";
        if (level) return l === level;
        return true;
      })
      .sort((a, b) => {
        const rank = { agotado: 0, bajo: 1, ok: 2 };
        return rank[stockLevel(a)] - rank[stockLevel(b)] || a.name.localeCompare(b.name);
      });
  }, [db.products, q, level, cat]);

  const moves = useMemo(() => {
    const t = norm(q);
    return db.movements
      .filter((m) => !moveType || m.type === moveType)
      .filter((m) => {
        if (!t) return true;
        const p = db.products.find((x) => x.id === m.productId);
        return norm(`${p?.name} ${p?.sku} ${m.note ?? ""}`).includes(t);
      })
      .slice(0, 300);
  }, [db, q, moveType]);

  const active = db.products.filter((p) => p.active);
  const value = active.reduce((s, p) => s + p.stock * p.cost, 0);

  return (
    <>
      <PageHeader title="Inventario" description="Stock físico, reservas por pedidos y movimientos." />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Productos activos" value={active.length} icon={<Boxes className="h-4 w-4" />} />
        <Stat label="Stock bajo" value={active.filter((p) => stockLevel(p) === "bajo").length} tone="orange" icon={<Warehouse className="h-4 w-4" />} />
        <Stat label="Agotados" value={active.filter((p) => stockLevel(p) === "agotado").length} tone="red" icon={<Warehouse className="h-4 w-4" />} />
        <Stat label="Valor del stock (a costo)" value={fmtMoney0(value)} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-4"
        items={[
          { value: "stock", label: "Stock actual" },
          { value: "movimientos", label: "Movimientos", count: db.movements.length },
        ]}
      />

      {tab === "stock" ? (
        <Card padded={false}>
          <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-[1fr_200px_200px]">
            <SearchInput value={q} onChange={setQ} placeholder="Buscar producto o código" />
            <Select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Nivel de stock">
              <option value="">Todos los niveles</option>
              <option value="alerta">Bajo o agotado</option>
              <option value="agotado">Agotados</option>
              <option value="bajo">Stock bajo</option>
              <option value="ok">Disponibles</option>
            </Select>
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoría">
              <option value="">Todas las categorías</option>
              {db.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          {rows.length === 0 ? (
            <EmptyState title="Sin productos para mostrar" />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                      <th className="px-4 py-2.5 font-medium">Producto</th>
                      <th className="px-3 py-2.5 font-medium">Código</th>
                      <th className="px-3 py-2.5 text-right font-medium">Stock físico</th>
                      <th className="px-3 py-2.5 text-right font-medium">Reservado</th>
                      <th className="px-3 py-2.5 text-right font-medium">Disponible</th>
                      <th className="px-3 py-2.5 text-right font-medium">Mínimo</th>
                      <th className="px-3 py-2.5 font-medium">Unidad</th>
                      <th className="px-3 py-2.5 font-medium">Estado</th>
                      <th className="px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.id} className="border-b border-line-2 last:border-0 hover:bg-surface-2">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3">
                            <ProductThumb product={p} size={30} />
                            <span className="font-medium">
                              {p.name} <span className="font-normal text-ink-3">{p.size}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[12px]">{p.sku}</td>
                        <td className="tabular px-3 py-2.5 text-right">{fmtNum(p.stock)}</td>
                        <td className="tabular px-3 py-2.5 text-right text-violet">{p.reserved ? fmtNum(p.reserved) : "—"}</td>
                        <td className={cx("tabular px-3 py-2.5 text-right font-semibold", available(p) <= 0 ? "text-bad" : available(p) <= p.minStock ? "text-warn" : "")}>{fmtNum(available(p))}</td>
                        <td className="tabular px-3 py-2.5 text-right text-ink-3">{p.minStock}</td>
                        <td className="px-3 py-2.5 text-ink-3">{p.baseUnit}</td>
                        <td className="px-3 py-2.5">
                          <StockBadge product={p} />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Button size="sm" onClick={() => setEditing(p)}>
                            Movimiento
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-line-2 md:hidden">
                {rows.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <ProductThumb product={p} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{p.name}</p>
                      <p className="tabular text-[12px] text-ink-3">
                        Disp. <b className="text-ink">{available(p)}</b> · físico {p.stock} · res. {p.reserved} · mín. {p.minStock}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StockBadge product={p} />
                      <button onClick={() => setEditing(p)} className="text-[12px] font-medium text-accent">
                        Movimiento
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      ) : (
        <Card padded={false}>
          <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-[1fr_220px]">
            <SearchInput value={q} onChange={setQ} placeholder="Buscar por producto, código o nota" />
            <Select value={moveType} onChange={(e) => setMoveType(e.target.value)} aria-label="Tipo">
              <option value="">Todos los tipos</option>
              {(Object.keys(MOVEMENT_LABEL) as MovementType[]).map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_LABEL[t]}
                </option>
              ))}
            </Select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line-2 bg-surface-2 text-left text-[12px] text-ink-3">
                  <th className="px-4 py-2.5 font-medium">Fecha</th>
                  <th className="px-3 py-2.5 font-medium">Producto</th>
                  <th className="px-3 py-2.5 font-medium">Tipo</th>
                  <th className="px-3 py-2.5 text-right font-medium">Cantidad</th>
                  <th className="px-3 py-2.5 text-right font-medium">Stock / reservado</th>
                  <th className="px-4 py-2.5 font-medium">Referencia</th>
                </tr>
              </thead>
              <tbody>
                {moves.map((m) => {
                  const p = db.products.find((x) => x.id === m.productId);
                  const order = m.orderId ? db.orders.find((o) => o.id === m.orderId) : undefined;
                  const tone = m.type === "ingreso" ? "green" : m.type === "reserva" || m.type === "liberacion" ? "violet" : m.type === "ajuste" ? "orange" : "slate";
                  return (
                    <tr key={m.id} className="border-b border-line-2 last:border-0">
                      <td className="px-4 py-2 whitespace-nowrap text-ink-3">{fmtDateTime(m.at)}</td>
                      <td className="px-3 py-2">{p ? `${p.name} ${p.size}` : "(eliminado)"}</td>
                      <td className="px-3 py-2">
                        <Badge tone={tone}>{MOVEMENT_LABEL[m.type]}</Badge>
                      </td>
                      <td className={cx("tabular px-3 py-2 text-right font-medium", m.quantity > 0 ? "text-ok" : "text-ink")}>
                        {m.quantity > 0 ? "+" : ""}
                        {m.quantity}
                      </td>
                      <td className="tabular px-3 py-2 text-right text-ink-3">
                        {m.stockAfter} / {m.reservedAfter}
                      </td>
                      <td className="px-4 py-2 text-ink-3">
                        {order ? (
                          <Link href={`/admin/pedidos/${order.id}`} className="font-mono text-accent hover:underline">
                            {orderCode(order.number)}
                          </Link>
                        ) : (
                          m.note ?? "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {editing && <MovementForm product={db.products.find((p) => p.id === editing.id)!} onClose={() => setEditing(null)} />}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <InventoryPage />
    </Suspense>
  );
}
