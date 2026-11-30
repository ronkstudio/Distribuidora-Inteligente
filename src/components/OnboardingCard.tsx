"use client";

import { CheckCircle2, Circle, Eraser, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Database } from "@/lib/domain/types";
import { startFromScratch } from "@/lib/cloud/repository";
import { cloudError } from "@/lib/cloud/supabase";
import { useCloud, useDb } from "@/lib/store/StoreProvider";
import { useConfirm } from "./ui/Modal";
import { useToast } from "./ui/Toast";
import { Button, Card, CardHeader, cx } from "./ui/primitives";

const DEMO_DOMAIN = ".demo.local";

/** true si todavía están los datos de ejemplo con los que se creó la distribuidora. */
export function hasSampleData(db: Database) {
  return db.clients.some((c) => c.email?.endsWith(DEMO_DOMAIN)) || db.settings.email.endsWith(DEMO_DOMAIN);
}

/** Contacto de ejemplo que no debería llegar a los comercios. */
function contactIsSample(db: Database) {
  const s = db.settings;
  return s.businessName === "Distribuidora Central" || s.email.endsWith(DEMO_DOMAIN) || s.phone === "11 4000-1234" || s.whatsapp === "11 5000-1234";
}

/** Borra todo para empezar con los datos propios (solo el dueño, con cuenta). */
export function StartFromScratchButton({ variant = "secondary", label = "Empezar de cero" }: { variant?: "primary" | "secondary"; label?: string }) {
  const cloud = useCloud();
  const db = useDb();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!cloud || cloud.role !== "dueno") return null;

  const run = async () => {
    const ok = await confirm({
      title: "¿Borrar todo y empezar de cero?",
      message: (
        <>
          Se borran <b>{db.products.length} productos, {db.clients.length} clientes y {db.orders.length} pedidos</b>, con sus cobros, listas de precios, movimientos e historial. No se puede deshacer.
          <br />
          <br />
          Se conservan tu cuenta, tu equipo y la configuración. Los datos de contacto de ejemplo se vacían para que cargues los tuyos.
        </>
      ),
      confirmLabel: "Borrar todo",
      cancelLabel: "No, volver",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await startFromScratch(cloud.companyId);
      await cloud.reload();
      toast.success("Listo: tu distribuidora está vacía para cargar tus datos");
    } catch (e) {
      toast.error(`No se pudo borrar: ${cloudError(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant={variant === "primary" ? "primary" : undefined} icon={<Eraser className="h-4 w-4" />} onClick={run} disabled={busy}>
      {busy ? "Borrando…" : label}
    </Button>
  );
}

/**
 * Primeros pasos de una distribuidora con cuenta: datos de contacto, catálogo, clientes,
 * zonas de reparto y el primer enlace a un comercio. Se va cuando está todo, o si se oculta.
 * En la demo se muestra solo si se empezó sin datos.
 */
export function OnboardingCard() {
  const db = useDb();
  const cloud = useCloud();
  const sample = hasSampleData(db);
  const hideKey = cloud ? `dc-primeros-pasos-oculto-${cloud.companyId}` : "dc-primeros-pasos-oculto";
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(!!localStorage.getItem(hideKey)), [hideKey]);

  if (cloud && cloud.role !== "dueno" && cloud.role !== "administracion") return null;
  // Demo en el navegador: los ejemplos son la demo.
  if (!cloud && sample) return null;

  const own = !sample;
  const steps = [
    {
      done: !contactIsSample(db) && !!db.settings.phone.trim() && !!(db.settings.whatsapp.trim() || db.settings.email.trim()),
      title: "Tus datos de contacto",
      text: "Nombre, teléfono, WhatsApp, dirección y horario. Los ven tus clientes en su tienda.",
      href: "/admin/configuracion",
      cta: "Completar",
    },
    {
      done: own && db.products.length > 0,
      title: "Tu catálogo",
      text: "Importalo desde una planilla de Excel con precios y presentaciones, o cargalo a mano.",
      href: "/admin/productos/?importar=1",
      cta: "Importar productos",
    },
    {
      done: own && db.clients.length > 0,
      title: "Tus clientes",
      text: "Comercios con su dirección, localidad y lista de precios. También desde Excel.",
      href: "/admin/clientes/?importar=1",
      cta: "Importar clientes",
    },
    {
      done: own && db.settings.delivery.zones.length > 0,
      title: "Zonas y días de reparto",
      text: "Así cada pedido sale con su fecha de entrega y el comercio sabe hasta cuándo pedir.",
      href: "/admin/configuracion/#zonas",
      cta: "Armar zonas",
    },
    {
      done: own && (cloud ? db.clients.some((c) => !!c.portalToken) : db.orders.length > 0),
      title: cloud ? "Mandá el primer enlace" : "Cargá el primer pedido",
      text: cloud ? "Abrí un cliente, copiá su enlace y mandáselo por WhatsApp: pide desde el celular con sus precios." : "Pegando un mensaje de WhatsApp o desde el portal del cliente.",
      href: cloud ? "/admin/clientes" : "/admin/cargar/?modo=texto",
      cta: cloud ? "Elegir cliente" : "Cargar pedido",
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length || (hidden && !sample)) return null;
  const next = steps.find((s) => !s.done);

  return (
    <Card padded={false} className="mb-6 border-accent-line">
      <CardHeader
        title="Primeros pasos"
        subtitle={`${done} de ${steps.length} listos · con esto tu distribuidora ya puede recibir pedidos`}
        actions={
          !sample && (
            <button
              onClick={() => {
                localStorage.setItem(hideKey, "1");
                setHidden(true);
              }}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-3 hover:bg-surface-3"
            >
              <X className="h-3.5 w-3.5" /> Ocultar
            </button>
          )
        }
      />
      {sample && cloud && (
        <div className="flex flex-col gap-3 border-b border-line-2 bg-warn-soft px-5 py-4 sm:flex-row sm:items-center">
          <Sparkles className="hidden h-5 w-5 shrink-0 text-warn sm:block" />
          <p className="min-w-0 flex-1 text-[13px] text-ink-2">
            <b className="text-ink">Estás usando datos de ejemplo.</b> Cuando quieras cargar los tuyos, borralos con un botón: se conservan tu cuenta y tu equipo.
            {cloud.role !== "dueno" && " Solo el dueño puede borrarlos."}
          </p>
          <StartFromScratchButton variant="primary" label="Borrar ejemplos" />
        </div>
      )}
      <ol className="grid gap-px bg-line-2 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((s, i) => {
          const current = s === next;
          return (
            <li key={s.title} className={cx("flex flex-col bg-surface p-4", s.done && "opacity-60")}>
              <div className="flex gap-3">
                {s.done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" /> : current ? <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-white">{i + 1}</span> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-ink-4" />}
                <span className="min-w-0">
                  <span className={cx("block text-sm font-medium", s.done && "line-through")}>{s.title}</span>
                  <span className="mt-0.5 block text-[13px] text-ink-3">{s.text}</span>
                </span>
              </div>
              {!s.done && (
                <Link href={s.href} className={cx("mt-3 ml-8 inline-flex h-8 w-fit items-center rounded-lg px-3 text-[13px] font-medium", current ? "bg-accent text-white hover:bg-accent-hover" : "border border-line text-ink-2 hover:bg-surface-2")}>
                  {s.cta}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
