"use client";

import {
  ArrowRight,
  Banknote,
  ClipboardPaste,
  Info,
  LayoutDashboard,
  MessageSquareWarning,
  Percent,
  ShoppingBag,
  Truck,
  UserRoundSearch,
} from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { portalHref } from "@/lib/routes";
import { useDb } from "@/lib/store/StoreProvider";
import { useEffect } from "react";
import { CLOUD_ENABLED, enterDemo } from "@/lib/cloud/supabase";

const FEATURES = [
  { icon: ClipboardPaste, title: "Del WhatsApp al pedido", text: "Pegás el mensaje del cliente y se arma el pedido. Lo dudoso queda marcado para revisar: nada se confirma solo." },
  { icon: ShoppingBag, title: "Portal para tus clientes", text: "Cada comercio ve tu catálogo con sus precios y pide desde el celular, a cualquier hora." },
  { icon: Percent, title: "Precios al día", text: "Aumentos por porcentaje a una categoría, una marca o todo el catálogo, o importados desde la planilla del proveedor." },
  { icon: Banknote, title: "Cobranza clara", text: "Cuenta corriente por cliente, deuda con antigüedad, límite de crédito y saldo anterior en la hoja del chofer." },
  { icon: Truck, title: "Depósito y reparto", text: "Hoja de preparación consolidada, hoja de reparto por localidad y remitos listos para imprimir." },
  { icon: UserRoundSearch, title: "Ventas que no se pierden", text: "Avisa qué clientes habituales dejaron de pedir, con el mensaje listo para mandarles." },
];

export default function Home() {
  const db = useDb();
  // Los accesos de esta página abren la demo. Para la distribuidora real está "Ingresar".
  useEffect(() => enterDemo(), []);
  // El recorrido usa clientes y pedidos de ejemplo: si se empezó de cero, no aplica.
  const hasDemoData = db.clients.some((c) => c.id === "cli_kiosco24");
  const TOUR = [
    { title: "Cargá un pedido de WhatsApp", text: "Con el mensaje de ejemplo: mirá qué reconoce y qué deja para revisar.", href: "/admin/cargar/?modo=texto&ejemplo=1" },
    { title: "Revisá las alertas", text: "Un pedido supera el límite de crédito del cliente y otro trae una cantidad inusual.", href: "/admin/pedidos/?estado=pendientes" },
    { title: "Prepará varios pedidos juntos", text: "Seleccioná los confirmados, pasalos a preparación e imprimí la hoja de depósito.", href: "/admin/pedidos/?estado=confirmado" },
    { title: "Comprá como un kiosco", text: "Abrí el portal de Kiosco 24 (mejor en el celular), armá el carrito y enviá el pedido.", href: portalHref("cli_kiosco24") },
    { title: "Cobrá y mirá quién debe", text: "Saldos por cliente, antigüedad de la deuda y registro de cobros.", href: "/admin/cobranzas" },
    { title: "Subí los precios un 8 %", text: "En Productos → Actualizar precios, con vista previa antes de aplicar.", href: "/admin/productos" },
  ];

  return (
    <main className="min-h-screen bg-surface-2">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5">
          <Logo size={34} />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{db.settings.businessName}</p>
            <p className="text-[12px] text-ink-3">Gestión de pedidos para distribuidoras · demo</p>
          </div>
          <Link href={CLOUD_ENABLED ? "/ingresar" : "/admin"} className="ml-auto flex h-9 items-center rounded-md bg-navy px-3.5 text-sm font-medium text-white hover:bg-navy-2">
            {CLOUD_ENABLED ? "Ingresar" : "Entrar al panel"}
          </Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-12 pb-10 sm:pt-16 lg:grid-cols-[1.15fr_1fr]">
        <div>
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-3 py-1 text-[12px] font-medium text-accent">
          <MessageSquareWarning className="h-3.5 w-3.5" /> Para distribuidoras y mayoristas que reciben pedidos por WhatsApp
        </p>
        <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-ink sm:text-5xl">Los pedidos, los precios y la cobranza de tu distribuidora, en orden.</h1>
        <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-3">
          Del mensaje desordenado al pedido revisado, preparado, entregado y cobrado. Y un portal para que tus clientes compren solos con su lista de precios.
        </p>
        {CLOUD_ENABLED && <p className="mt-7 text-[13px] font-medium text-ink-3">Probá la demo, con datos de ejemplo:</p>}
        <div className={`${CLOUD_ENABLED ? "mt-2" : "mt-7"} grid gap-3 sm:max-w-2xl sm:grid-cols-2`}>
          <Link href="/admin" className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-accent-line">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy text-white">
              <LayoutDashboard className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Panel de la distribuidora</span>
              <span className="block text-[13px] text-ink-3">Pedidos, stock, precios, cobranza</span>
            </span>
            <ArrowRight className="h-4 w-4 text-ink-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link href="/portal" className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-accent-line">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold text-ink">Portal del comercio</span>
              <span className="block text-[13px] text-ink-3">Cómo compran tus clientes</span>
            </span>
            <ArrowRight className="h-4 w-4 text-ink-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        </div>
        <HeroPreview />
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-px bg-line-2 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="bg-surface p-6">
              <f.icon className="h-5 w-5 text-accent" />
              <h2 className="mt-3 text-[15px] font-semibold text-ink">{f.title}</h2>
              <p className="mt-1 text-sm leading-relaxed text-ink-3">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-12">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Probalo en 3 minutos</h2>
        <p className="mt-1 text-sm text-ink-3">Seis pasos con datos de ejemplo. Podés tocar todo: después restaurás los datos desde Configuración.</p>
        {!hasDemoData && (
          <p className="mt-5 rounded-xl border border-line bg-surface px-4 py-4 text-sm text-ink-2">
            Estás usando tus propios datos, así que el recorrido (que usa los datos de ejemplo) está oculto. Para verlo, restaurá los datos de demostración en{" "}
            <Link href="/admin/configuracion" className="font-medium text-accent hover:underline">
              Configuración
            </Link>
            .
          </p>
        )}
        <ol className={`mt-5 grid gap-3 md:grid-cols-2 lg:grid-cols-3${hasDemoData ? "" : " hidden"}`}>
          {TOUR.map((t, i) => (
            <li key={t.title}>
              <Link href={t.href} className="group flex h-full gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent-line hover:bg-accent-soft/30">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-[13px] font-semibold text-white">{i + 1}</span>
                <span>
                  <span className="flex items-center gap-1 text-sm font-semibold text-ink">
                    {t.title} <ArrowRight className="h-3.5 w-3.5 text-ink-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-3">{t.text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <footer className="mx-auto max-w-6xl px-5 pb-12">
        <div className="flex gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-4" />
          <p>
            Versión de demostración sin usuarios ni contraseñas. Los datos son ficticios y se guardan solo en este navegador: lo que cargues no lo ve nadie más. No envía mensajes ni se
            conecta con WhatsApp, bancos ni medios de pago. Las marcas aparecen solo como ejemplo.
          </p>
        </div>
      </footer>
    </main>
  );
}

/** Ilustración del flujo principal: mensaje de WhatsApp → pedido revisado. Solo HTML, sin imágenes. */
function HeroPreview() {
  const lines = [
    { qty: "5", name: "Aceite de girasol 900 ml", pres: "Unidad", ok: true },
    { qty: "2", name: "Fideos spaghetti 500 g", pres: "Caja x20", ok: true },
    { qty: "10", name: "Yerba mate 1 kg", pres: "Unidad", ok: true },
    { qty: "3", name: "¿Lavandina 2 L o 1 L?", pres: "Revisar", ok: false },
  ];
  return (
    <div className="relative mx-auto w-full max-w-md" aria-hidden>
      <div className="w-[85%] rounded-2xl rounded-tl-sm bg-[#dcf8c6] px-4 py-3 text-[13px] leading-relaxed text-[#1f2c24] shadow-sm">
        Hola! mandame 5 aceites de 900, 2 cajas de fideos, 10 yerbas y 3 lavandinas. Gracias
        <span className="mt-1 block text-right text-[10px] text-[#5b7a64]">09:12 ✓✓</span>
      </div>
      <div className="mt-4 ml-auto w-[92%] rounded-xl border border-line bg-surface shadow-[var(--shadow-pop)]">
        <div className="flex items-center justify-between border-b border-line-2 px-4 py-2.5">
          <span className="text-[13px] font-semibold text-ink">Pedido para revisar</span>
          <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn">1 a revisar</span>
        </div>
        <ul className="divide-y divide-line-2 text-[12px]">
          {lines.map((l) => (
            <li key={l.name} className="flex items-center gap-2 px-4 py-2">
              <span className="tabular w-6 font-semibold text-ink">{l.qty}</span>
              <span className={l.ok ? "flex-1 text-ink-2" : "flex-1 font-medium text-warn"}>{l.name}</span>
              <span className={l.ok ? "text-ink-3" : "rounded bg-warn-soft px-1.5 text-warn"}>{l.pres}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between border-t border-line-2 px-4 py-2.5">
          <span className="text-[12px] text-ink-3">Precios de la lista del cliente</span>
          <span className="rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white">Revisar y crear</span>
        </div>
      </div>
    </div>
  );
}
