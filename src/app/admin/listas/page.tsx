"use client";

import { Plus, Printer, RotateCcw, Trash2, Users } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ProductThumb } from "@/components/domain";
import { Modal, useConfirm } from "@/components/ui/Modal";
import { Badge, Button, Card, CardHeader, Field, Input, LinkButton, PageHeader, SearchInput, Select, Textarea, cx } from "@/components/ui/primitives";
import { PRICE_LIST_KIND_LABEL } from "@/lib/domain/constants";
import type { PriceList, PriceListKind } from "@/lib/domain/types";
import { setClientPriceList } from "@/lib/services/catalog";
import { createPriceList, deletePriceList, listUnitPrice, setListPrice, updatePriceList, type PriceListInput } from "@/lib/services/pricing";
import { useStore } from "@/lib/store/StoreProvider";
import { fmtMoney, plural } from "@/lib/utils/format";
import { norm } from "@/lib/utils/id";

function ListForm({ list, onClose }: { list?: PriceList; onClose: (id?: string) => void }) {
  const { db, mutate } = useStore();
  const [v, setV] = useState<PriceListInput>(list ? { name: list.name, kind: list.kind, description: list.description, adjustmentPct: list.adjustmentPct } : { name: "", kind: "personalizada", description: "", adjustmentPct: 0 });
  const [copy, setCopy] = useState("");
  const submit = () => {
    if (list) {
      if (mutate((d) => updatePriceList(d, list.id, v), "Lista actualizada") !== undefined) onClose(list.id);
    } else {
      const l = mutate((d) => createPriceList(d, v, copy || undefined), "Lista creada");
      if (l) onClose(l.id);
    }
  };
  return (
    <Modal
      open
      onClose={() => onClose()}
      title={list ? "Editar lista" : "Nueva lista de precios"}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancelar</Button>
          <Button variant="primary" onClick={submit} disabled={!v.name.trim()}>
            {list ? "Guardar" : "Crear lista"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" required className="sm:col-span-2">
          <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Ej.: Lista Kioscos Zona Oeste" />
        </Field>
        <Field label="Tipo">
          <Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as PriceListKind })}>
            {Object.entries(PRICE_LIST_KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ajuste general sobre precio base (%)" hint="Negativo = descuento. Se usa en productos sin precio propio.">
          <Input type="number" step={0.5} value={v.adjustmentPct} onChange={(e) => setV({ ...v, adjustmentPct: Number(e.target.value) })} />
        </Field>
        {!list && (
          <Field label="Copiar precios propios de" className="sm:col-span-2">
            <Select value={copy} onChange={(e) => setCopy(e.target.value)}>
              <option value="">No copiar (empezar vacía)</option>
              {db.priceLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Descripción" className="sm:col-span-2">
          <Textarea className="min-h-[60px]" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function PriceCell({ listId, productId, own, computed }: { listId: string; productId: string; own: number | undefined; computed: number }) {
  const { mutate } = useStore();
  const [val, setVal] = useState<string>(own !== undefined ? String(own) : "");
  const commit = () => {
    const t = val.trim();
    const next = t === "" ? null : Number(t.replace(",", "."));
    if (next !== null && (!Number.isFinite(next) || next < 0)) {
      setVal(own !== undefined ? String(own) : "");
      return;
    }
    if ((next ?? undefined) === own) return;
    mutate((d) => setListPrice(d, listId, productId, next), next === null ? "Precio propio quitado: usa el ajuste general" : "Precio actualizado");
  };
  return (
    <div className="flex items-center justify-end gap-1">
      <div className="relative w-28">
        <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-[12px] text-ink-4">$</span>
        <input
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder={String(computed)}
          inputMode="decimal"
          className={cx("tabular h-8 w-full rounded-md border bg-surface pr-2 pl-5 text-right text-sm placeholder:text-ink-4 focus:border-accent focus:outline-none", own !== undefined ? "border-accent-line bg-accent-soft/40" : "border-line")}
          aria-label="Precio propio"
        />
      </div>
      {own !== undefined ? (
        <button onClick={() => { setVal(""); mutate((d) => setListPrice(d, listId, productId, null), "Precio propio quitado"); }} className="rounded p-1 text-ink-4 hover:text-ink-2" title="Quitar precio propio (usar ajuste general)">
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      ) : (
        <span className="w-[22px]" />
      )}
    </div>
  );
}

function ListsPage() {
  const { db, mutate } = useStore();
  const sp = useSearchParams();
  const confirm = useConfirm();
  const [selected, setSelected] = useState<string | undefined>(sp.get("lista") ?? db.priceLists[0]?.id);
  const [compare, setCompare] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ open: boolean; list?: PriceList }>({ open: false });
  const list = db.priceLists.find((l) => l.id === selected) ?? db.priceLists[0];
  const cmp = db.priceLists.find((l) => l.id === compare);
  const clients = db.clients.filter((c) => c.priceListId === list?.id);

  const products = useMemo(() => {
    const t = norm(q);
    return db.products.filter((p) => p.active && (!t || norm(`${p.name} ${p.brand} ${p.sku}`).includes(t)));
  }, [db.products, q]);

  if (!list) return null;

  return (
    <>
      <PageHeader
        title="Listas de precios"
        description="Cada cliente compra según su lista. Los cambios afectan pedidos nuevos; los pedidos existentes conservan sus precios."
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
            Nueva lista
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <div className="space-y-2">
          {db.priceLists.map((l) => {
            const n = db.clients.filter((c) => c.priceListId === l.id).length;
            return (
              <button
                key={l.id}
                onClick={() => setSelected(l.id)}
                className={cx("w-full rounded-xl border bg-surface p-4 text-left transition-colors", l.id === list.id ? "border-accent ring-3 ring-accent/10" : "border-line hover:border-accent-line")}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-ink">{l.name}</p>
                  <Badge tone="blue">{PRICE_LIST_KIND_LABEL[l.kind]}</Badge>
                </div>
                <p className="mt-1 text-[12px] text-ink-3">
                  {l.adjustmentPct === 0 ? "Precio base" : `${l.adjustmentPct > 0 ? "+" : ""}${l.adjustmentPct}% sobre base`} · {Object.keys(l.prices).length} precios propios
                </p>
                <p className="mt-1 flex items-center gap-1 text-[12px] text-ink-3">
                  <Users className="h-3 w-3" /> {plural(n, "cliente")}
                </p>
              </button>
            );
          })}
        </div>

        <div className="min-w-0 space-y-6">
          <Card padded={false}>
            <CardHeader
              title={list.name}
              subtitle={list.description || "Sin descripción"}
              actions={
                <>
                  <LinkButton size="sm" href={`/imprimir/?tipo=lista&lista=${list.id}`} icon={<Printer className="h-3.5 w-3.5" />}>
                    PDF para clientes
                  </LinkButton>
                  <Button size="sm" onClick={() => setForm({ open: true, list })}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    icon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={async () => {
                      const ok = await confirm({ title: `¿Eliminar "${list.name}"?`, message: "Se perderán sus precios propios. Los pedidos existentes no cambian.", confirmLabel: "Eliminar", danger: true });
                      if (ok && mutate((d) => deletePriceList(d, list.id), "Lista eliminada") !== undefined) setSelected(db.priceLists.find((l) => l.id !== list.id)?.id);
                    }}
                  >
                    Eliminar
                  </Button>
                </>
              }
            />
            <div className="border-b border-line-2 px-5 py-3">
              <p className="mb-2 text-[13px] font-medium text-ink-2">Clientes con esta lista</p>
              <div className="flex flex-wrap gap-2">
                {clients.length === 0 && <span className="text-[13px] text-ink-3">Ninguno.</span>}
                {clients.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 py-0.5 pr-1 pl-2.5 text-[13px]">
                    {c.name}
                    <select
                      value={c.priceListId}
                      onChange={(e) => mutate((d) => setClientPriceList(d, c.id, e.target.value), `${c.name}: lista cambiada`)}
                      className="max-w-[24px] cursor-pointer bg-transparent text-[12px] text-ink-4"
                      title="Cambiar lista"
                      aria-label={`Cambiar lista de ${c.name}`}
                    >
                      {db.priceLists.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </span>
                ))}
                <select
                  value=""
                  onChange={(e) => e.target.value && mutate((d) => setClientPriceList(d, e.target.value, list.id), "Lista asignada")}
                  className="h-7 rounded-full border border-dashed border-line bg-surface px-2 text-[13px] text-ink-3"
                  aria-label="Asignar cliente"
                >
                  <option value="">+ Asignar cliente…</option>
                  {db.clients
                    .filter((c) => c.priceListId !== list.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="grid gap-3 border-b border-line-2 p-4 sm:grid-cols-[1fr_240px]">
              <SearchInput value={q} onChange={setQ} placeholder="Buscar producto" />
              <Select value={compare} onChange={(e) => setCompare(e.target.value)} aria-label="Comparar con">
                <option value="">Comparar con… (opcional)</option>
                {db.priceLists
                  .filter((l) => l.id !== list.id)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
              </Select>
            </div>
            <p className="border-b border-line-2 bg-surface-2 px-4 py-2 text-[12px] text-ink-3">
              Precios por unidad base. Dejá el campo vacío para usar el ajuste general ({list.adjustmentPct}%). Las cajas y packs se calculan con su equivalencia.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-b border-line-2 text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2.5 font-medium">Producto</th>
                    <th className="px-3 py-2.5 text-right font-medium">Precio base</th>
                    <th className="px-3 py-2.5 text-right font-medium">Precio propio</th>
                    <th className="px-3 py-2.5 text-right font-medium">Vigente</th>
                    <th className="px-3 py-2.5 text-right font-medium">vs. base</th>
                    {cmp && <th className="px-4 py-2.5 text-right font-medium">{cmp.name}</th>}
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const eff = listUnitPrice(db, p, list.id);
                    const diff = p.price ? ((eff - p.price) / p.price) * 100 : 0;
                    const other = cmp ? listUnitPrice(db, p, cmp.id) : 0;
                    return (
                      <tr key={p.id} className="border-b border-line-2 last:border-0">
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-2.5">
                            <ProductThumb product={p} size={28} />
                            <span className="min-w-0">
                              <span className="block truncate font-medium">
                                {p.name} <span className="font-normal text-ink-3">{p.size}</span>
                              </span>
                              <span className="text-[11px] text-ink-4">{p.sku}</span>
                            </span>
                          </div>
                        </td>
                        <td className="tabular px-3 py-2 text-right text-ink-3">{fmtMoney(p.price)}</td>
                        <td className="px-3 py-2">
                          <PriceCell key={`${list.id}-${p.id}-${list.prices[p.id] ?? "x"}`} listId={list.id} productId={p.id} own={list.prices[p.id]} computed={eff} />
                        </td>
                        <td className="tabular px-3 py-2 text-right font-semibold">{fmtMoney(eff)}</td>
                        <td className={cx("tabular px-3 py-2 text-right text-[13px]", diff < 0 ? "text-ok" : diff > 0 ? "text-warn" : "text-ink-4")}>
                          {diff === 0 ? "—" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%`}
                        </td>
                        {cmp && (
                          <td className="tabular px-4 py-2 text-right">
                            {fmtMoney(other)}
                            <span className={cx("block text-[11px]", eff < other ? "text-ok" : eff > other ? "text-warn" : "text-ink-4")}>
                              {eff === other ? "igual" : `${eff < other ? "" : "+"}${fmtMoney(eff - other)}`}
                            </span>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
      {form.open && (
        <ListForm
          list={form.list}
          onClose={(id) => {
            setForm({ open: false });
            if (id) setSelected(id);
          }}
        />
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <ListsPage />
    </Suspense>
  );
}
