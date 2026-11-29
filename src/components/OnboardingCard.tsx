"use client";

import { CheckCircle2, Circle } from "lucide-react";
import Link from "next/link";
import { useDb } from "@/lib/store/StoreProvider";
import { Card, CardHeader, cx } from "./ui/primitives";

/**
 * Primeros pasos para una distribuidora que empieza con sus propios datos.
 * Se muestra mientras falte algo esencial (catálogo, clientes o el primer pedido).
 */
export function OnboardingCard() {
  const db = useDb();
  const steps = [
    { done: db.products.length > 0, title: "Cargá tu catálogo", text: "Importalo desde Excel en Productos → Importar / exportar, o cargalo a mano.", href: "/admin/productos" },
    { done: db.clients.length > 0, title: "Agregá tus clientes", text: "Con su localidad y lista de precios.", href: "/admin/clientes/?nuevo=1" },
    { done: db.settings.delivery.zones.length > 0, title: "Definí zonas y días de reparto", text: "Así cada pedido sale con su fecha de entrega.", href: "/admin/configuracion" },
    { done: db.orders.length > 0, title: "Cargá o recibí el primer pedido", text: "Pegando un mensaje de WhatsApp o desde el portal del cliente.", href: "/admin/cargar/?modo=texto" },
  ];
  if (db.products.length > 0 && db.clients.length > 0 && db.orders.length > 0) return null;
  const done = steps.filter((s) => s.done).length;

  return (
    <Card padded={false} className="mb-6 border-accent-line">
      <CardHeader title="Primeros pasos" subtitle={`${done} de ${steps.length} listos · en pocos minutos tenés la distribuidora funcionando`} />
      <ol className="grid gap-px bg-line-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <li key={s.title} className="bg-surface">
            <Link href={s.href} className={cx("flex h-full gap-3 p-4 hover:bg-surface-2", s.done && "opacity-60")}>
              {s.done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-ink-4" />}
              <span>
                <span className={cx("block text-sm font-medium", s.done && "line-through")}>{s.title}</span>
                <span className="mt-0.5 block text-[13px] text-ink-3">{s.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}
