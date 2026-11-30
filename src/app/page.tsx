"use client";

import {
  ArrowRight,
  Banknote,
  ClipboardPaste,
  Link2,
  Lock,
  Percent,
  ShoppingBag,
  Truck,
  UserPlus,
  Users,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { CLOUD_ENABLED } from "@/lib/cloud/supabase";

const FEATURES = [
  { icon: ClipboardPaste, title: "Del WhatsApp al pedido", text: "Pegás el mensaje del cliente y se arma el pedido. Lo dudoso queda marcado para revisar: nada se confirma solo." },
  { icon: ShoppingBag, title: "Portal para tus clientes", text: "Cada comercio recibe su enlace y pide desde el celular, con su lista de precios, a cualquier hora." },
  { icon: Percent, title: "Precios al día", text: "Aumentos por porcentaje a una categoría, una marca o todo el catálogo, o importados desde la planilla del proveedor." },
  { icon: Banknote, title: "Cobranza clara", text: "Cuenta corriente por cliente, deuda con antigüedad, límite de crédito y saldo anterior en la hoja del chofer." },
  { icon: Warehouse, title: "Stock y depósito", text: "Reserva al confirmar, descuenta al entregar. Hoja de preparación consolidada y alertas de faltantes." },
  { icon: Truck, title: "Reparto", text: "Zonas y días de entrega, hoja de reparto por localidad y remitos listos para imprimir." },
];

const STEPS = [
  { icon: UserPlus, title: "Creá tu cuenta", text: "Con tu email. Creás tu distribuidora vacía o con datos de ejemplo para practicar." },
  { icon: ClipboardPaste, title: "Cargá productos y clientes", text: "A mano o importando la planilla de Excel que ya usás." },
  { icon: Link2, title: "Mandale el enlace a cada comercio", text: "Lo abre una vez y ya puede pedir. Sin usuario ni contraseña para tus clientes." },
];

const ROLES = [
  { role: "Dueño", text: "Todo, incluido el equipo." },
  { role: "Administración", text: "Pedidos, precios, clientes y cobranza." },
  { role: "Depósito", text: "Preparación de pedidos y stock." },
  { role: "Chofer", text: "Entregas y cobros en la calle." },
];

function Brand() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-navy text-[13px] font-semibold text-white" aria-hidden>
        DI
      </span>
      <span className="font-semibold text-ink">Distribuidora Inteligente</span>
    </span>
  );
}

export default function Home() {
  const signup = CLOUD_ENABLED ? "/ingresar/?crear=1" : "/demo";
  return (
    <main className="min-h-screen bg-surface-2">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5">
          <Brand />
          <nav className="ml-auto flex items-center gap-2">
            <Link href="/demo" className="hidden h-9 items-center rounded-md px-3 text-sm text-ink-3 hover:text-ink sm:flex">
              Ver demo
            </Link>
            {CLOUD_ENABLED && (
              <Link href="/ingresar" className="flex h-9 items-center rounded-md bg-navy px-3.5 text-sm font-medium text-white hover:bg-navy-2">
                Ingresar
              </Link>
            )}
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 pt-14 pb-12 sm:pt-20">
        <h1 className="max-w-3xl text-3xl leading-tight font-semibold tracking-tight text-ink sm:text-5xl">Los pedidos, los precios y la cobranza de tu distribuidora, en orden.</h1>
        <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-3">
          Para distribuidoras y mayoristas que reciben pedidos por WhatsApp, teléfono y en la calle. Del mensaje desordenado al pedido preparado, entregado y cobrado, con todo tu equipo trabajando
          sobre los mismos datos.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link href={signup} className="group inline-flex h-11 items-center gap-2 rounded-lg bg-accent px-5 text-[15px] font-medium text-white hover:bg-accent-hover">
            {CLOUD_ENABLED ? "Crear mi distribuidora" : "Ver la demo"}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          {CLOUD_ENABLED && (
            <Link href="/demo" className="inline-flex h-11 items-center rounded-lg border border-line bg-surface px-5 text-[15px] font-medium text-ink-2 hover:border-accent-line">
              Probar con datos de ejemplo
            </Link>
          )}
        </div>
        {CLOUD_ENABLED && <p className="mt-3 text-[13px] text-ink-3">¿Sos un comercio? Entrá con el enlace que te mandó tu distribuidora.</p>}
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

      <section className="mx-auto max-w-6xl px-5 py-14">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Cómo se empieza</h2>
        <ol className="mt-5 grid gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3 rounded-xl border border-line bg-surface p-5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-[13px] font-semibold text-white">{i + 1}</span>
              <span>
                <span className="block text-sm font-semibold text-ink">{s.title}</span>
                <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-3">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-5 pb-14 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-6">
          <Users className="h-5 w-5 text-accent" />
          <h2 className="mt-3 text-[15px] font-semibold text-ink">Tu equipo, cada uno con lo suyo</h2>
          <p className="mt-1 text-sm text-ink-3">Invitás a cada persona con un enlace y le asignás un rol.</p>
          <ul className="mt-4 divide-y divide-line-2 text-sm">
            {ROLES.map((r) => (
              <li key={r.role} className="flex gap-3 py-2">
                <span className="w-32 shrink-0 font-medium text-ink">{r.role}</span>
                <span className="text-ink-3">{r.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-line bg-surface p-6">
          <Lock className="h-5 w-5 text-accent" />
          <h2 className="mt-3 text-[15px] font-semibold text-ink">Tus datos son tuyos</h2>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-3">
            <li>Cada distribuidora ve solo sus productos, clientes, pedidos y stock. Lo controla la base de datos, no la pantalla.</li>
            <li>Cada comercio ve solo su catálogo, sus precios y sus pedidos: nunca costos, stock exacto ni otros clientes.</li>
            <li>Si dos personas tocan lo mismo a la vez, no se pisan: el segundo cambio se frena y se avisa.</li>
            <li>No manda mensajes automáticos ni se conecta con bancos ni medios de pago.</li>
          </ul>
        </div>
      </section>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 py-6 text-[13px] text-ink-3">
          <Brand />
          <span className="ml-auto flex gap-4">
            <Link href="/demo" className="hover:text-ink">
              Demo
            </Link>
            {CLOUD_ENABLED && (
              <Link href="/ingresar" className="hover:text-ink">
                Ingresar
              </Link>
            )}
          </span>
        </div>
      </footer>
    </main>
  );
}
