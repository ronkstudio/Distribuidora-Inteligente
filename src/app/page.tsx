"use client";

import { ArrowRight, LayoutDashboard, ShoppingBag, Info } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { useDb } from "@/lib/store/StoreProvider";

export default function Home() {
  const db = useDb();
  return (
    <main className="min-h-screen bg-surface-2">
      <div className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-5 py-12">
        <div className="mb-10 flex items-center gap-3">
          <Logo size={40} />
          <div>
            <p className="text-lg font-semibold text-ink">{db.settings.businessName}</p>
            <p className="text-[13px] text-ink-3">Plataforma de gestión de pedidos · versión de demostración</p>
          </div>
        </div>
        <h1 className="max-w-2xl text-3xl leading-tight font-semibold tracking-tight text-ink sm:text-4xl">Pedidos desordenados, convertidos en órdenes claras.</h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-3">
          Elegí una de las dos experiencias. Ambas comparten los mismos datos: un pedido hecho en el portal aparece en el panel de administración.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <Link href="/admin" className="group rounded-xl border border-line bg-surface p-6 shadow-[var(--shadow-card)] transition-colors hover:border-accent-line">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy text-white">
              <LayoutDashboard className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-ink">Panel de administración</h2>
            <p className="mt-1 text-sm text-ink-3">Dashboard, pedidos, carga de pedidos por texto o foto, productos, clientes, inventario y listas de precios.</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent">
              Entrar como administrador <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
          <Link href="/portal" className="group rounded-xl border border-line bg-surface p-6 shadow-[var(--shadow-card)] transition-colors hover:border-accent-line">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-white">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-base font-semibold text-ink">Portal de compradores</h2>
            <p className="mt-1 text-sm text-ink-3">Catálogo con el precio de cada cliente, carrito, pedido y seguimiento. Pensado para el celular.</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent">
              Entrar como comprador <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        </div>

        <div className="mt-8 flex gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-3">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-4" />
          <p>
            Acceso de demostración sin autenticación real. Los datos (ficticios) se guardan en este navegador mediante localStorage y se pueden restaurar desde Configuración. Las marcas
            se usan solo como ejemplo; precios, stock y clientes son inventados.
          </p>
        </div>
      </div>
    </main>
  );
}
