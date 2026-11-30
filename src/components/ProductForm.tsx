"use client";

import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Product } from "@/lib/domain/types";
import { addCategory, createProduct, newPresentation, updateProduct, validateProduct, type ProductInput } from "@/lib/services/catalog";
import { useStore } from "@/lib/store/StoreProvider";
import { resizeImage } from "@/lib/utils/files";
import { uploadProductImage } from "@/lib/cloud/storage";
import { cloudError } from "@/lib/cloud/supabase";
import { useToast } from "./ui/Toast";
import { fmtMoney } from "@/lib/utils/format";
import { ProductThumb } from "./domain";
import { Modal } from "./ui/Modal";
import { Button, Field, Input, Select, Textarea, Toggle } from "./ui/primitives";

function emptyInput(categoryId: string, unit = "unidad"): ProductInput {
  return {
    sku: "",
    name: "",
    brand: "",
    categoryId,
    description: "",
    size: "",
    baseUnit: unit,
    presentations: [newPresentation("Unidad", 1)],
    price: 0,
    cost: 0,
    stock: 0,
    minStock: 10,
    active: true,
    keywords: [],
  };
}

export function ProductForm({ open, onClose, product }: { open: boolean; onClose: () => void; product?: Product }) {
  const { db, mutate, cloud } = useStore();
  const toast = useToast();
  const [v, setV] = useState<ProductInput>(() =>
    product
      ? {
          sku: product.sku,
          name: product.name,
          brand: product.brand,
          categoryId: product.categoryId,
          description: product.description,
          size: product.size,
          baseUnit: product.baseUnit,
          presentations: structuredClone(product.presentations),
          price: product.price,
          cost: product.cost,
          minStock: product.minStock,
          active: product.active,
          image: product.image,
          keywords: product.keywords,
        }
      : emptyInput(db.categories[0]?.id ?? "", db.settings.units[0] ?? "unidad"),
  );
  const [kw, setKw] = useState((product?.keywords ?? []).join(", "));
  // Sin categorías (base nueva): se pide crear una en el mismo formulario.
  const [newCat, setNewCat] = useState<string | null>(db.categories.length ? null : "");
  const [touched, setTouched] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const errs = validateProduct(db, { ...v, keywords: [] }, product?.id);
  const set = <K extends keyof ProductInput>(k: K, val: ProductInput[K]) => setV((x) => ({ ...x, [k]: val }));
  const err = (k: string) => (touched ? errs[k] : undefined);

  const submit = () => {
    setTouched(true);
    if (Object.keys(errs).length) return;
    const input = { ...v, keywords: kw.split(",").map((s) => s.trim()).filter(Boolean) };
    const ok = product ? mutate((d) => updateProduct(d, product.id, input), "Producto actualizado") : mutate((d) => createProduct(d, input), "Producto creado");
    if (ok !== undefined) onClose();
  };

  const margin = v.price > 0 ? ((v.price - v.cost) / v.price) * 100 : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={product ? `Editar ${product.name}` : "Nuevo producto"}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={submit}>
            {product ? "Guardar cambios" : "Crear producto"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <ProductThumb product={{ image: v.image, categoryId: v.categoryId, name: v.name }} size={64} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
              {v.image ? "Cambiar foto" : "Subir foto (opcional)"}
            </Button>
            {v.image && (
              <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => set("image", undefined)}>
                Quitar
              </Button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const small = await resizeImage(f, 480, 0.8);
                if (!cloud) return set("image", small);
                try {
                  set("image", await uploadProductImage(cloud.companyId, small));
                } catch (err) {
                  toast.error(`No se pudo subir la foto: ${cloudError(err)}`);
                }
              }}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre" required error={err("name")} className="sm:col-span-2">
            <Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Ej.: Aceite de girasol" invalid={!!err("name")} />
          </Field>
          <Field label="Código SKU" required error={err("sku")}>
            <Input value={v.sku} onChange={(e) => set("sku", e.target.value)} placeholder="ALM-014" invalid={!!err("sku")} />
          </Field>
          <Field label="Marca">
            <Input value={v.brand} onChange={(e) => set("brand", e.target.value)} />
          </Field>
          <Field label="Categoría" required error={err("categoryId")}>
            {newCat !== null ? (
              <div className="flex gap-2">
                <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Ej.: Almacén" autoFocus />
                <Button
                  size="sm"
                  className="!h-9"
                  onClick={() => {
                    const c = mutate((d) => addCategory(d, newCat), "Categoría creada");
                    if (c) {
                      set("categoryId", c.id);
                      setNewCat(null);
                    }
                  }}
                >
                  Crear
                </Button>
                {db.categories.length > 0 && (
                  <Button size="sm" variant="ghost" className="!h-9" onClick={() => setNewCat(null)}>
                    Cancelar
                  </Button>
                )}
              </div>
            ) : (
              <Select value={v.categoryId} onChange={(e) => (e.target.value === "__nueva__" ? setNewCat("") : set("categoryId", e.target.value))}>
                {db.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__nueva__">+ Nueva categoría…</option>
              </Select>
            )}
          </Field>
          <Field label="Contenido / medida" hint="Ej.: 900 ml, 1 kg, 2,25 L">
            <Input value={v.size} onChange={(e) => set("size", e.target.value)} />
          </Field>
          <Field label="Unidad de venta base" hint="Unidad en la que se cuenta el stock">
            <Select value={v.baseUnit} onChange={(e) => set("baseUnit", e.target.value)}>
              {[...new Set([...db.settings.units, v.baseUnit])].map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Descripción" className="sm:col-span-2">
            <Textarea value={v.description} onChange={(e) => set("description", e.target.value)} className="min-h-[60px]" />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <Field label="Precio base" required error={err("price")} hint="Por unidad base">
            <Input type="number" min={0} step="0.01" value={v.price} onChange={(e) => set("price", Number(e.target.value))} invalid={!!err("price")} />
          </Field>
          <Field label="Costo" error={err("cost")} hint={v.price > 0 ? `Margen ${margin.toFixed(0)}%` : undefined}>
            <Input type="number" min={0} step="0.01" value={v.cost} onChange={(e) => set("cost", Number(e.target.value))} />
          </Field>
          {!product && (
            <Field label="Stock inicial" error={err("stock")}>
              <Input type="number" min={0} value={v.stock ?? 0} onChange={(e) => set("stock", Number(e.target.value))} />
            </Field>
          )}
          <Field label="Stock mínimo" error={err("minStock")}>
            <Input type="number" min={0} value={v.minStock} onChange={(e) => set("minStock", Number(e.target.value))} />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <p className="text-[13px] font-medium text-ink-2">Presentaciones y equivalencias</p>
              <p className="text-[12px] text-ink-3">Cuántas unidades base contiene cada presentación. El stock se descuenta en unidades base.</p>
            </div>
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => set("presentations", [...v.presentations, newPresentation("Caja x12", 12)])}>
              Agregar
            </Button>
          </div>
          <div className="overflow-hidden rounded-lg border border-line">
            <div className="grid grid-cols-[1fr_90px_90px_100px_36px] gap-2 bg-surface-2 px-3 py-2 text-[12px] font-medium text-ink-3">
              <span>Nombre</span>
              <span>Equivale a</span>
              <span>Desc. %</span>
              <span className="text-right">Precio base</span>
              <span />
            </div>
            {v.presentations.map((p, i) => (
              <div key={p.id} className="grid grid-cols-[1fr_90px_90px_100px_36px] items-center gap-2 border-t border-line-2 px-3 py-2">
                <Input value={p.name} onChange={(e) => set("presentations", v.presentations.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                <Input type="number" min={1} step={1} value={p.factor} onChange={(e) => set("presentations", v.presentations.map((x, k) => (k === i ? { ...x, factor: Number(e.target.value) } : x)))} aria-label="Equivalencia" />
                <Input type="number" min={0} max={90} step={0.5} value={p.discountPct} onChange={(e) => set("presentations", v.presentations.map((x, k) => (k === i ? { ...x, discountPct: Number(e.target.value) } : x)))} aria-label="Descuento" />
                <span className="tabular text-right text-sm">{fmtMoney(v.price * p.factor * (1 - p.discountPct / 100))}</span>
                <button onClick={() => set("presentations", v.presentations.filter((_, k) => k !== i))} disabled={v.presentations.length === 1} className="rounded p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad disabled:opacity-30" aria-label="Quitar presentación">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {err("presentations") && <p className="mt-1 text-[12px] text-bad">{err("presentations")}</p>}
        </div>

        <Field label="Sinónimos para el intérprete de texto" hint="Separados por coma. Ej.: aceite, girasol. Ayudan a reconocer el producto en mensajes.">
          <Input value={kw} onChange={(e) => setKw(e.target.value)} />
        </Field>
        <Toggle checked={v.active} onChange={(x) => set("active", x)} label="Producto activo" description="Los productos inactivos no aparecen en el portal ni en la carga de pedidos." />
      </div>
    </Modal>
  );
}
