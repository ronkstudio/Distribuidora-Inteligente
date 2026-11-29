"use client";

import { AlertTriangle, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Modal, useConfirm } from "@/components/ui/Modal";
import type { DeliveryZone } from "@/lib/domain/types";
import { WEEKDAYS_SHORT, citiesWithoutZone, deleteZone, saveZone } from "@/lib/services/delivery";
import { useStore } from "@/lib/store/StoreProvider";
import { Badge, Button, Card, CardHeader, Field, Input, Select, cx } from "./ui/primitives";

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // lunes primero

function ZoneForm({ zone, onClose }: { zone?: DeliveryZone; onClose: () => void }) {
  const { db, mutate } = useStore();
  const [name, setName] = useState(zone?.name ?? "");
  const [cities, setCities] = useState(zone?.cities.join(", ") ?? "");
  const [days, setDays] = useState<number[]>(zone?.days ?? []);
  const free = citiesWithoutZone(db);
  const save = () => {
    const r = mutate((d) => saveZone(d, { name, cities: cities.split(",").map((c) => c.trim()), days }, zone?.id), "Zona guardada");
    if (r) onClose();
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
        <Field label="Nombre">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Zona norte" autoFocus />
        </Field>
        <Field label="Localidades" hint="Separadas por coma. Se usa la localidad cargada en cada cliente.">
          <Input value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Ej.: Morón, Haedo, Castelar" />
        </Field>
        {free.length > 0 && (
          <p className="text-[12px] text-ink-3">
            Sin zona:{" "}
            {free.map((c) => (
              <button key={c} onClick={() => setCities((v) => (v.trim() ? `${v.replace(/,\s*$/, "")}, ${c}` : c))} className="mr-1 mb-1 rounded-full border border-line px-2 py-0.5 hover:border-accent-line hover:text-accent">
                + {c}
              </button>
            ))}
          </p>
        )}
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink-2">Días de reparto</p>
          <div className="flex flex-wrap gap-1.5">
            {ORDER.map((d) => (
              <button
                key={d}
                onClick={() => setDays((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d]))}
                className={cx("h-9 w-12 rounded-md border text-sm font-medium", days.includes(d) ? "border-accent bg-accent text-white" : "border-line text-ink-2 hover:bg-surface-2")}
                aria-pressed={days.includes(d)}
              >
                {WEEKDAYS_SHORT[d]}
              </button>
            ))}
          </div>
        </div>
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
  const free = citiesWithoutZone(db);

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
              <p className="mt-0.5 text-[12px] text-ink-3">{z.cities.join(", ")}</p>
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
        {zones.length === 0 && <li className="px-5 py-4 text-sm text-ink-3">Sin zonas: los pedidos se cargan sin fecha de entrega sugerida.</li>}
      </ul>
      <div className="space-y-3 border-t border-line-2 px-5 py-4">
        <Field label="Hora límite para entrar en el reparto" hint="Del día anterior a la entrega. Ej.: con 18 h, lo pedido el lunes a las 17 sale el martes.">
          <Select value={cutoffHour} onChange={(e) => mutate((d) => void (d.settings.delivery.cutoffHour = Number(e.target.value)), "Hora límite actualizada")} className="!w-40">
            {[10, 12, 14, 16, 17, 18, 19, 20, 22].map((h) => (
              <option key={h} value={h}>
                {h}:00 h
              </option>
            ))}
          </Select>
        </Field>
        {free.length > 0 && (
          <p className="flex items-start gap-2 text-[12px] text-warn">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Localidades de clientes sin zona: {free.join(", ")}.
          </p>
        )}
      </div>
      {editing && <ZoneForm zone={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}
