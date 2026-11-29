"use client";

import { useState } from "react";
import type { Client } from "@/lib/domain/types";
import { createClient, updateClient, validateClient, type ClientInput } from "@/lib/services/catalog";
import { useStore } from "@/lib/store/StoreProvider";
import { Modal } from "./ui/Modal";
import { Button, Field, Input, Select, Textarea, Toggle } from "./ui/primitives";

export function ClientForm({ open, onClose, client, onCreated }: { open: boolean; onClose: () => void; client?: Client; onCreated?: (c: Client) => void }) {
  const { db, mutate } = useStore();
  const [v, setV] = useState<ClientInput>(() =>
    client
      ? { ...client }
      : { name: "", legalName: "", cuit: "", contactName: "", phone: "", email: "", address: "", city: "", priceListId: db.priceLists[0]?.id ?? "", active: true, notes: "" },
  );
  const [touched, setTouched] = useState(false);
  const errs = validateClient(db, v, client?.id);
  const err = (k: string) => (touched ? errs[k] : undefined);
  const set = <K extends keyof ClientInput>(k: K, val: ClientInput[K]) => setV((x) => ({ ...x, [k]: val }));
  // Omitimos `id` y `createdAt` del objeto al editar.
  const clean = (): ClientInput => {
    const { name, legalName, cuit, contactName, phone, email, address, city, priceListId, active, notes, creditLimit } = v;
    return { name, legalName, cuit, contactName, phone, email, address, city, priceListId, active, notes, creditLimit: creditLimit && creditLimit > 0 ? creditLimit : undefined };
  };

  const submit = () => {
    setTouched(true);
    if (Object.keys(errs).length) return;
    if (client) {
      if (mutate((d) => updateClient(d, client.id, clean()), "Cliente actualizado") !== undefined) onClose();
    } else {
      const c = mutate((d) => createClient(d, clean()), "Cliente creado");
      if (c) {
        onCreated?.(c);
        onClose();
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={client ? `Editar ${client.name}` : "Nuevo cliente"}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={submit}>
            {client ? "Guardar cambios" : "Crear cliente"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre comercial" required error={err("name")}>
          <Input value={v.name} onChange={(e) => set("name", e.target.value)} invalid={!!err("name")} placeholder="Ej.: Almacén La Estrella" />
        </Field>
        <Field label="Razón social">
          <Input value={v.legalName ?? ""} onChange={(e) => set("legalName", e.target.value)} />
        </Field>
        <Field label="CUIT" error={err("cuit")}>
          <Input value={v.cuit ?? ""} onChange={(e) => set("cuit", e.target.value)} placeholder="20-12345678-9" invalid={!!err("cuit")} />
        </Field>
        <Field label="Nombre del contacto" required error={err("contactName")}>
          <Input value={v.contactName} onChange={(e) => set("contactName", e.target.value)} invalid={!!err("contactName")} />
        </Field>
        <Field label="Teléfono" required error={err("phone")}>
          <Input value={v.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" invalid={!!err("phone")} />
        </Field>
        <Field label="Email" error={err("email")}>
          <Input type="email" value={v.email ?? ""} onChange={(e) => set("email", e.target.value)} invalid={!!err("email")} />
        </Field>
        <Field label="Dirección" required error={err("address")}>
          <Input value={v.address} onChange={(e) => set("address", e.target.value)} invalid={!!err("address")} />
        </Field>
        <Field label="Localidad" required error={err("city")}>
          <Input value={v.city} onChange={(e) => set("city", e.target.value)} invalid={!!err("city")} />
        </Field>
        <Field label="Lista de precios" required error={err("priceListId")}>
          <Select value={v.priceListId} onChange={(e) => set("priceListId", e.target.value)}>
            {db.priceLists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.adjustmentPct > 0 ? "+" : ""}
                {l.adjustmentPct}% sobre base)
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Límite de crédito" hint="Saldo deudor máximo. Vacío = sin límite. Supera el límite: se avisa, no se bloquea." error={err("creditLimit")}>
          <Input type="number" min={0} step="1000" value={v.creditLimit ?? ""} onChange={(e) => set("creditLimit", e.target.value === "" ? undefined : Number(e.target.value))} placeholder="Sin límite" />
        </Field>
        <Field label="Observaciones internas" className="sm:col-span-2">
          <Textarea value={v.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="Horarios de entrega, forma de pago, preferencias…" />
        </Field>
        <div className="sm:col-span-2">
          <Toggle checked={v.active} onChange={(x) => set("active", x)} label="Cliente activo" description="Los clientes inactivos no pueden ingresar al portal ni recibir pedidos nuevos." />
        </div>
      </div>
    </Modal>
  );
}
