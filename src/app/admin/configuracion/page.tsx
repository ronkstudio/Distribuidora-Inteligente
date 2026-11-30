"use client";

import { Check, Database as DbIcon, Download, ImagePlus, Pencil, Plus, RotateCcw, Sparkles, Trash2, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { DeliveryZonesCard } from "@/components/DeliveryZonesCard";
import { TeamCard } from "@/components/TeamCard";
import { useToast } from "@/components/ui/Toast";
import { ScheduleEditor } from "@/components/ScheduleEditor";
import { defaultSchedule, normalizeSchedule, scheduleErrors, scheduleSummary, type WeekSchedule } from "@/lib/services/schedule";
import { StartFromScratchButton } from "@/components/OnboardingCard";
import { Logo } from "@/components/Logo";
import { useConfirm } from "@/components/ui/Modal";
import { Button, Card, CardHeader, DemoNotice, Field, Input, PageHeader, Select, Toggle } from "@/components/ui/primitives";
import type { Settings } from "@/lib/domain/types";
import { logAudit } from "@/lib/services/audit";
import { addCategory, deleteCategory, renameCategory } from "@/lib/services/catalog";
import { parseBackup } from "@/lib/data/repository";
import { createEmptyDatabase } from "@/lib/data/seed";
import { useStore } from "@/lib/store/StoreProvider";
import { resizeImage } from "@/lib/utils/files";
import { dayKey } from "@/lib/utils/format";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SettingsPage() {
  const { db, mutate, reset, restore, repo, cloud } = useStore();
  const backupRef = useRef<HTMLInputElement>(null);

  const importBackup = async (file: File) => {
    let next;
    try {
      next = parseBackup(await file.text());
    } catch (e) {
      await confirm({ title: "No se pudo leer el respaldo", message: e instanceof Error ? e.message : String(e), confirmLabel: "Entendido" });
      return;
    }
    const ok = await confirm({
      title: "Restaurar respaldo",
      message: `Se reemplazarán todos los datos de este navegador por los del archivo "${file.name}": ${next.orders.length} pedidos, ${next.products.length} productos y ${next.clients.length} clientes. Exportá antes los datos actuales si los querés conservar.`,
      confirmLabel: "Reemplazar datos",
      danger: true,
    });
    if (ok) {
      restore(next);
      location.reload();
    }
  };
  const confirm = useConfirm();
  const toast = useToast();
  const [biz, setBiz] = useState(() => ({
    businessName: db.settings.businessName,
    address: db.settings.address,
    phone: db.settings.phone,
    email: db.settings.email,
    contactName: db.settings.contactName,
    whatsapp: db.settings.whatsapp,
  }));
  const savedSchedule = normalizeSchedule(db.settings.schedule);
  const [schedule, setSchedule] = useState<WeekSchedule>(() => savedSchedule ?? defaultSchedule());
  /** Sin horario guardado, el de ejemplo no se publica hasta que se toque. */
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const scheduleDirty = (savedSchedule || scheduleTouched) && JSON.stringify(schedule) !== JSON.stringify(savedSchedule);
  const [touched, setTouched] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [editCat, setEditCat] = useState<{ id: string; name: string } | null>(null);
  const [newUnit, setNewUnit] = useState("");
  const logoRef = useRef<HTMLInputElement>(null);

  const bizErr: Record<string, string> = {};
  if (!biz.businessName.trim()) bizErr.businessName = "Ingresá el nombre comercial";
  if (biz.email && !EMAIL_RE.test(biz.email)) bizErr.email = "Email inválido";
  if (!biz.phone.trim()) bizErr.phone = "Ingresá un teléfono";
  if (scheduleErrors(schedule).some(Boolean)) bizErr.schedule = "Revisá el horario";
  const dirty = (Object.keys(biz) as (keyof typeof biz)[]).some((k) => biz[k] !== (db.settings[k] ?? "")) || !!scheduleDirty;

  const saveBiz = () => {
    setTouched(true);
    if (Object.keys(bizErr).length) return;
    mutate((d) => {
      Object.assign(d.settings, biz, { businessName: biz.businessName.trim() });
      if (savedSchedule || scheduleTouched) {
        d.settings.schedule = schedule;
        d.settings.hours = scheduleSummary(schedule);
      }
      logAudit(d, "configuracion", "modificacion", "Datos de la distribuidora actualizados");
    }, "Datos guardados");
  };

  const setOrders = <K extends keyof Settings["orders"]>(k: K, v: Settings["orders"][K], label: string) =>
    mutate((d) => {
      d.settings.orders[k] = v;
      logAudit(d, "configuracion", "modificacion", `Configuración de pedidos: ${label}`);
    }, "Configuración guardada");

  const setDisplay = <K extends keyof Settings["display"]>(k: K, v: Settings["display"][K]) =>
    mutate((d) => {
      d.settings.display[k] = v;
    }, "Preferencia guardada");

  const usage = repo && "usageBytes" in repo ? (repo as { usageBytes: () => number }).usageBytes() : 0;

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `distribuidora-datos-${dayKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <PageHeader title="Configuración" description="Datos de la distribuidora, catálogos auxiliares y reglas de pedidos." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card padded={false} className="xl:row-span-2">
          <CardHeader title="Distribuidora" subtitle="Se muestra en el panel y en el portal de compradores" />
          <div className="space-y-4 p-5">
            <div className="flex items-center gap-4">
              <Logo size={56} />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => logoRef.current?.click()}>
                  {db.settings.logo ? "Cambiar logo" : "Subir logo"}
                </Button>
                {db.settings.logo && (
                  <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => mutate((d) => void (d.settings.logo = undefined), "Logo quitado")}>
                    Quitar
                  </Button>
                )}
                <input
                  ref={logoRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const url = await resizeImage(f, 256, 0.9);
                    mutate((d) => {
                      d.settings.logo = url;
                      logAudit(d, "configuracion", "modificacion", "Logo actualizado");
                    }, "Logo actualizado");
                  }}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre comercial" required error={touched ? bizErr.businessName : undefined} className="sm:col-span-2">
                <Input value={biz.businessName} onChange={(e) => setBiz({ ...biz, businessName: e.target.value })} />
              </Field>
              <Field label="Dirección" hint="Se muestra a los comercios en Contacto, con enlace al mapa." className="sm:col-span-2">
                <Input value={biz.address} onChange={(e) => setBiz({ ...biz, address: e.target.value })} />
              </Field>
              <Field label="Teléfono" required error={touched ? bizErr.phone : undefined}>
                <Input value={biz.phone} onChange={(e) => setBiz({ ...biz, phone: e.target.value })} />
              </Field>
              <Field label="WhatsApp de ventas" hint="Con código de área, ej.: 11 5555-0101. Los comercios lo ven en su portal para escribirte.">
                <Input value={biz.whatsapp} onChange={(e) => setBiz({ ...biz, whatsapp: e.target.value })} />
              </Field>
              <Field label="Email" error={touched ? bizErr.email : undefined}>
                <Input type="email" value={biz.email} onChange={(e) => setBiz({ ...biz, email: e.target.value })} />
              </Field>
              <Field label="Responsable / administrador">
                <Input value={biz.contactName} onChange={(e) => setBiz({ ...biz, contactName: e.target.value })} />
              </Field>
              <Field label="Horario de atención" hint={scheduleSummary(schedule) ? `Tus clientes lo ven así en Contacto: ${scheduleSummary(schedule)}` : "Tus clientes lo ven en Contacto."} error={touched ? bizErr.schedule : undefined} className="sm:col-span-2">
                <ScheduleEditor
                  value={schedule}
                  onChange={(v) => {
                    setSchedule(v);
                    setScheduleTouched(true);
                  }}
                />
              </Field>
              <Field label="Moneda" hint="Pesos argentinos. Multimoneda no incluida en esta versión.">
                <Select value="ARS" disabled>
                  <option value="ARS">ARS — Peso argentino</option>
                </Select>
              </Field>
            </div>
            <div className="flex justify-end">
              <Button variant="primary" disabled={!dirty} onClick={saveBiz}>
                Guardar datos
              </Button>
            </div>
          </div>
        </Card>

        <div id="zonas" className="scroll-mt-20">
          <DeliveryZonesCard />
        </div>

        <Card padded={false}>
          <CardHeader title="Pedidos" subtitle="Reglas de revisión y stock" />
          <div className="space-y-4 p-5">
            <Toggle
              checked={db.settings.orders.autoReserveOnPreparation}
              onChange={(v) => setOrders("autoReserveOnPreparation", v, `reserva automática ${v ? "activada" : "desactivada"}`)}
              label="Reservar stock al pasar a “En preparación”"
              description="Si está apagado, la reserva se hace manualmente desde el pedido."
            />
            <Toggle
              checked={db.settings.orders.allowPriceEdit}
              onChange={(v) => setOrders("allowPriceEdit", v, `edición de precios ${v ? "permitida" : "bloqueada"}`)}
              label="Permitir modificar precios en pedidos"
              description="Permite cambiar el precio de un producto al cargar o editar un pedido."
            />
            <Field label="Estado inicial de pedidos del portal">
              <Select value={db.settings.orders.portalInitialStatus} onChange={(e) => setOrders("portalInitialStatus", e.target.value as "recibido", `estado inicial del portal: ${e.target.value}`)}>
                <option value="recibido">Recibido</option>
                <option value="pendiente_revision">Pendiente de revisión</option>
              </Select>
            </Field>
            <Field label="Marcar “cantidad inusual” cuando supera la compra habitual por" hint="Se compara con el promedio de pedidos anteriores del mismo cliente.">
              <Select value={String(db.settings.orders.unusualQtyFactor)} onChange={(e) => setOrders("unusualQtyFactor", Number(e.target.value), `cantidad inusual ×${e.target.value}`)}>
                {[2, 2.5, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    × {n}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="text-[12px] text-ink-3">Próximo número de pedido: P-{String(db.settings.orders.nextOrderNumber).padStart(5, "0")}</p>
          </div>
        </Card>

        <Card padded={false}>
          <CardHeader title="Preferencias de visualización" />
          <div className="space-y-3 p-5">
            <Toggle checked={db.settings.display.showCostInProducts} onChange={(v) => setDisplay("showCostInProducts", v)} label="Mostrar costo en el catálogo de productos" />
          </div>
        </Card>

        <Card padded={false}>
          <CardHeader title="Categorías" subtitle={`${db.categories.length} categorías`} />
          <ul className="divide-y divide-line-2">
            {db.categories.map((c) => {
              const n = db.products.filter((p) => p.categoryId === c.id).length;
              return (
                <li key={c.id} className="flex items-center gap-2 px-5 py-2">
                  {editCat?.id === c.id ? (
                    <>
                      <Input value={editCat.name} onChange={(e) => setEditCat({ ...editCat, name: e.target.value })} className="!h-8" autoFocus />
                      <Button size="sm" variant="primary" icon={<Check className="h-3.5 w-3.5" />} onClick={() => mutate((d) => renameCategory(d, c.id, editCat.name), "Categoría renombrada") !== undefined && setEditCat(null)} aria-label="Guardar" />
                      <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => setEditCat(null)} aria-label="Cancelar" />
                    </>
                  ) : (
                    <>
                      <span className="flex-1 text-sm">{c.name}</span>
                      <span className="text-[12px] text-ink-3">{n} {n === 1 ? "producto" : "productos"}</span>
                      <button onClick={() => setEditCat({ id: c.id, name: c.name })} className="rounded p-1.5 text-ink-4 hover:bg-surface-3 hover:text-ink-2" aria-label="Renombrar">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={async () => (await confirm({ title: `¿Eliminar "${c.name}"?`, confirmLabel: "Eliminar", danger: true })) && mutate((d) => deleteCategory(d, c.id), "Categoría eliminada")}
                        className="rounded p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad"
                        aria-label="Eliminar"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2 border-t border-line-2 p-4">
            <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Nueva categoría" onKeyDown={(e) => e.key === "Enter" && mutate((d) => addCategory(d, newCat), "Categoría creada") && setNewCat("")} />
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => mutate((d) => addCategory(d, newCat), "Categoría creada") && setNewCat("")}>
              Agregar
            </Button>
          </div>
        </Card>

        <Card padded={false}>
          <CardHeader title="Unidades de medida" subtitle="Unidades base disponibles para los productos" />
          <div className="flex flex-wrap gap-2 p-5">
            {db.settings.units.map((u) => {
              const used = db.products.filter((p) => p.baseUnit === u).length;
              return (
                <span key={u} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 py-0.5 pr-1 pl-3 text-[13px]">
                  {u}
                  <button
                    title={used ? `La usan ${used} productos: la conservan, pero no aparece para productos nuevos` : "Quitar"}
                    onClick={async () => {
                      if (db.settings.units.length === 1) return toast.error("Tiene que quedar al menos una unidad");
                      if (used && !(await confirm({ title: `¿Quitar "${u}"?`, message: `La usan ${used} productos: la conservan, pero ya no aparece para cargar productos nuevos.`, confirmLabel: "Quitar" }))) return;
                      mutate((d) => void (d.settings.units = d.settings.units.filter((x) => x !== u)), "Unidad quitada");
                    }}
                    className="rounded-full p-0.5 text-ink-4 hover:text-bad"
                    aria-label={`Quitar ${u}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
          </div>
          <div className="flex gap-2 border-t border-line-2 p-4">
            <Input value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="Ej.: bidón" />
            <Button
              icon={<Plus className="h-4 w-4" />}
              onClick={() =>
                mutate((d) => {
                  const u = newUnit.trim().toLowerCase();
                  if (!u) throw new Error("Ingresá una unidad");
                  if (d.settings.units.includes(u)) throw new Error("Esa unidad ya existe");
                  d.settings.units.push(u);
                }, "Unidad agregada") !== undefined && setNewUnit("")
              }
            >
              Agregar
            </Button>
          </div>
        </Card>

        {cloud && <TeamCard />}

        <Card padded={false} className="xl:col-span-2">
          <CardHeader
            title="Datos y almacenamiento"
            subtitle={cloud ? "Guardados en la nube: los ve tu equipo desde cualquier dispositivo, y nadie de otra distribuidora." : "Esta versión guarda todo en este navegador (localStorage)."}
          />
          {cloud ? (
            <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center">
              <p className="text-[13px] text-ink-3">
                {db.orders.length} pedidos · {db.products.length} productos · {db.clients.length} clientes · {db.movements.length} movimientos · {db.audit.length} eventos
              </p>
              <div className="flex flex-wrap gap-2">
                <Button icon={<Download className="h-4 w-4" />} onClick={exportJson}>
                  Exportar respaldo (JSON)
                </Button>
                {cloud.role === "dueno" && <StartFromScratchButton />}
              </div>
            </div>
          ) : (
          <div className="grid gap-4 p-5 md:grid-cols-[1fr_auto] md:items-center">
            <div className="space-y-2 text-sm text-ink-2">
              <p className="flex items-center gap-2">
                <DbIcon className="h-4 w-4 text-ink-4" /> Espacio usado: <b>{(usage / 1024 / 1024).toFixed(2)} MB</b> de ~5 MB disponibles
              </p>
              <p className="text-[13px] text-ink-3">
                {db.orders.length} pedidos · {db.products.length} productos · {db.clients.length} clientes · {db.movements.length} movimientos · {db.audit.length} eventos
              </p>
              <DemoNotice>
                Acceso de demostración sin autenticación real. Para usar con varios usuarios o dispositivos hace falta un backend (la capa de datos está preparada para migrar a una base como Supabase).
              </DemoNotice>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button icon={<Download className="h-4 w-4" />} onClick={exportJson}>
                Exportar respaldo (JSON)
              </Button>
              <Button icon={<Upload className="h-4 w-4" />} onClick={() => backupRef.current?.click()}>
                Restaurar desde respaldo
              </Button>
              <input
                ref={backupRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importBackup(f);
                  e.target.value = "";
                }}
              />
              <Button
                icon={<Sparkles className="h-4 w-4" />}
                onClick={async () => {
                  const ok = await confirm({
                    title: "Empezar con mis datos",
                    message:
                      "Se borran los productos, clientes, pedidos, cobros y zonas de ejemplo de este navegador. Se conservan el nombre y los datos de contacto de la distribuidora. Después podés importar tu catálogo desde una planilla. Exportá un respaldo antes si querés conservar algo.",
                    confirmLabel: "Empezar de cero",
                    danger: true,
                  });
                  if (!ok) return;
                  const s = db.settings;
                  restore(createEmptyDatabase({ businessName: s.businessName, address: s.address, phone: s.phone, email: s.email, contactName: s.contactName, whatsapp: s.whatsapp, logo: s.logo }));
                  // Al Dashboard, que muestra los primeros pasos.
                  location.href = location.pathname.replace(/configuracion\/?$/, "");
                }}
              >
                Empezar con mis datos
              </Button>
              <Button
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" />}
                onClick={async () => {
                  const ok = await confirm({
                    title: "Restaurar datos de demostración",
                    message: "Se borrarán todos los cambios hechos en este navegador (pedidos, productos, clientes, precios y configuración) y se cargarán los datos de ejemplo de nuevo.",
                    confirmLabel: "Restaurar",
                    danger: true,
                  });
                  if (ok) {
                    reset();
                    setBiz({ businessName: "Distribuidora Central", address: "", phone: "", email: "", contactName: "", whatsapp: "" });
                    location.reload();
                  }
                }}
              >
                Restaurar datos demo
              </Button>
            </div>
          </div>
          )}
        </Card>
      </div>
    </>
  );
}
