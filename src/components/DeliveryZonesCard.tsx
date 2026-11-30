"use client";

import { AlertTriangle, Pencil, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Modal, useConfirm } from "@/components/ui/Modal";
import type { DeliveryZone } from "@/lib/domain/types";
import { WEEKDAYS_SHORT, assignCityToZone, clientCities, deleteZone, saveZone } from "@/lib/services/delivery";
import { useStore } from "@/lib/store/StoreProvider";
import { norm } from "@/lib/utils/id";
import { Badge, Button, Card, CardHeader, Field, Input, Select, cx } from "./ui/primitives";

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // lunes primero

function DayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {ORDER.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d])}
          className={cx("h-9 w-12 rounded-md border text-sm font-medium", value.includes(d) ? "border-accent bg-accent text-white" : "border-line text-ink-2 hover:bg-surface-2")}
          aria-pressed={value.includes(d)}
        >
          {WEEKDAYS_SHORT[d]}
        </button>
      ))}
    </div>
  );
}

/**
 * Zona: nombre, días y localidades. Las localidades se eligen tocando las de tus clientes
 * (con cuántos clientes tiene cada una); solo se escribe una si todavía no hay clientes ahí.
 */
function ZoneForm({ zone, onClose }: { zone?: DeliveryZone; onClose: () => void }) {
  const { db, mutate } = useStore();
  const [name, setName] = useState(zone?.name ?? "");
  const [cities, setCities] = useState<string[]>(zone?.cities ?? []);
  const [days, setDays] = useState<number[]>(zone?.days ?? []);
  const [extra, setExtra] = useState("");
  const known = useMemo(() => clientCities(db), [db]);
  const has = (c: string) => cities.some((x) => norm(x) === norm(c));
  const toggle = (c: string) => setCities((v) => (has(c) ? v.filter((x) => norm(x) !== norm(c)) : [...v, c]));
  const addExtra = () => {
    const parts = extra.split(",").map((x) => x.trim()).filter(Boolean);
    setCities((v) => [...v, ...parts.filter((p) => !v.some((x) => norm(x) === norm(p)))]);
    setExtra("");
  };
  const others = cities.filter((c) => !known.some((k) => norm(k.city) === norm(c)));

  const save = () => {
    const finalName = name.trim() || (cities.length ? `${cities.slice(0, 2).join(" y ")}${cities.length > 2 ? " y alrededores" : ""}` : "");
    const r = mutate((d) => saveZone(d, { name: finalName, cities, days }, zone?.id), "Zona guardada");
    if (r !== undefined) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={zone ? "Editar zona de reparto" : "Nueva zona de reparto"}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">¿Qué días reparten?</p>
          <DayPicker value={days} onChange={setDays} />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">
            Localidades <span className="font-normal text-ink-3">· tocá para sumar o sacar</span>
          </p>
          {known.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {known.map((k) => {
                const on = has(k.city);
                const elsewhere = !on && k.zone && k.zone.id !== zone?.id;
                return (
                  <button
                    key={k.city}
                    type="button"
                    onClick={() => toggle(k.city)}
                    disabled={!!elsewhere}
                    title={elsewhere ? `Ya está en ${k.zone!.name}` : undefined}
                    className={cx(
                      "rounded-full border px-3 py-1 text-[13px]",
                      on ? "border-accent bg-accent text-white" : elsewhere ? "border-line text-ink-4 line-through opacity-60" : "border-line text-ink-2 hover:border-accent-line hover:text-accent",
                    )}
                    aria-pressed={on}
                  >
                    {k.city} <span className={on ? "text-white/70" : "text-ink-4"}>· {k.clients}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[13px] text-ink-3">Cuando cargues clientes, sus localidades aparecen acá para elegirlas con un toque.</p>
          )}
          {others.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {others.map((c) => (
                <span key={c} className="inline-flex items-center gap-1 rounded-full border border-accent bg-accent py-1 pr-1.5 pl-3 text-[13px] text-white">
                  {c}
                  <button type="button" onClick={() => toggle(c)} aria-label={`Sacar ${c}`} className="rounded-full p-0.5 hover:bg-white/20">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <Input
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addExtra();
                }
              }}
              placeholder="Otra localidad (sin clientes todavía)"
            />
            <Button onClick={addExtra} disabled={!extra.trim()}>
              Sumar
            </Button>
          </div>
        </div>
        <Field label="Nombre" hint="Opcional: si lo dejás vacío se arma con las localidades.">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Zona oeste" />
        </Field>
      </div>
    </Modal>
  );
}

/** Zonas y días de reparto: definen la fecha de entrega sugerida y lo que ve el comercio en el portal. */
export function DeliveryZonesCard() {
  const { db, mutate } = useStore();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<DeliveryZone | "new" | null>(null);
  const { zones, cutoffHour } = db.settings.delivery;
  const cities = useMemo(() => clientCities(db), [db]);
  const free = cities.filter((c) => !c.zone);
  const freeClients = free.reduce((s, c) => s + c.clients, 0);

  return (
    <Card padded={false}>
      <CardHeader
        title="Zonas y días de reparto"
        subtitle="Definen la fecha de entrega sugerida de cada pedido y lo que ve el comercio en el portal"
        actions={
          <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing("new")}>
            Zona
          </Button>
        }
      />
      <ul className="divide-y divide-line-2">
        {zones.map((z) => (
          <li key={z.id} className="flex items-start gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{z.name}</p>
              <p className="mt-0.5 text-[12px] text-ink-3">{z.cities.length ? z.cities.join(", ") : "Sin localidades"}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {ORDER.filter((d) => z.days.includes(d)).map((d) => (
                  <Badge key={d} tone="blue">
                    {WEEKDAYS_SHORT[d]}
                  </Badge>
                ))}
              </div>
            </div>
            <button onClick={() => setEditing(z)} className="rounded p-1.5 text-ink-3 hover:bg-surface-3" aria-label={`Editar ${z.name}`}>
              <Pencil className="h-4 w-4" />
            </button>
            <button
              onClick={async () => (await confirm({ title: `Eliminar la zona ${z.name}`, message: "Los pedidos ya cargados conservan su fecha de entrega.", confirmLabel: "Eliminar", danger: true })) && mutate((d) => deleteZone(d, z.id), "Zona eliminada")}
              className="rounded p-1.5 text-ink-3 hover:bg-bad-soft hover:text-bad"
              aria-label={`Eliminar ${z.name}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
        {zones.length === 0 && <li className="px-5 py-4 text-sm text-ink-3">Sin zonas: los pedidos se cargan sin fecha de entrega sugerida. Creá una zona eligiendo los días y tocando las localidades de tus clientes.</li>}
      </ul>

      {free.length > 0 && (
        <div className="border-t border-line-2 px-5 py-4">
          <p className="mb-2 flex items-start gap-2 text-[13px] text-warn">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <b>{free.length === 1 ? "1 localidad" : `${free.length} localidades`} sin zona</b> ({freeClients} {freeClients === 1 ? "cliente" : "clientes"}). Asignalas acá:
            </span>
          </p>
          <ul className="space-y-1.5">
            {free.map((c) => (
              <li key={c.city} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm">
                  {c.city} <span className="text-[12px] text-ink-3">· {c.clients} {c.clients === 1 ? "cliente" : "clientes"}</span>
                </span>
                <Select
                  value=""
                  onChange={(e) => {
                    if (e.target.value === "nueva") setEditing("new");
                    else if (e.target.value) mutate((d) => assignCityToZone(d, c.city, e.target.value), `${c.city} asignada`);
                  }}
                  className="!h-8 !w-44 text-[13px]"
                  aria-label={`Zona para ${c.city}`}
                >
                  <option value="">Elegir zona…</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                  <option value="nueva">+ Zona nueva…</option>
                </Select>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border-t border-line-2 px-5 py-4">
        <Field label="Hora límite para entrar en el reparto" hint="Del día anterior a la entrega. Ej.: con 18 h, lo pedido el lunes a las 17 sale el martes.">
          <Select value={cutoffHour} onChange={(e) => mutate((d) => void (d.settings.delivery.cutoffHour = Number(e.target.value)), "Hora límite actualizada")} className="!w-40">
            {[10, 12, 14, 16, 17, 18, 19, 20, 22].map((h) => (
              <option key={h} value={h}>
                {h}:00 h
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {editing && <ZoneForm zone={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}
