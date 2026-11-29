"use client";

import { ArrowLeft, ChevronRight, Info, Store } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { useDb } from "@/lib/store/StoreProvider";
import { portalHref } from "@/lib/routes";

export default function PortalAccess() {
  const db = useDb();
  const clients = db.clients.filter((c) => c.active);
  return (
    <main className="min-h-screen bg-surface-2">
      <div className="mx-auto max-w-md px-5 py-10">
        <Link href="/" className="mb-8 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> Inicio de la demo
        </Link>
        <div className="flex items-center gap-3">
          <Logo size={44} />
          <div>
            <p className="text-lg font-semibold">{db.settings.businessName}</p>
            <p className="text-[13px] text-ink-3">Portal de pedidos para comercios</p>
          </div>
        </div>
        <h1 className="mt-8 text-xl font-semibold">¿Con qué comercio querés ingresar?</h1>
        <div className="mt-3 flex gap-2 rounded-lg border border-warn-line bg-warn-soft px-3 py-2.5 text-[13px] leading-snug text-warn">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Acceso de demostración: no hay contraseña ni autenticación real. Cada comercio ve solo su catálogo, sus precios y sus pedidos.</p>
        </div>
        <ul className="mt-4 overflow-hidden rounded-xl border border-line bg-surface">
          {clients.map((c) => (
            <li key={c.id} className="border-b border-line-2 last:border-0">
              <Link href={portalHref(c.id)} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-accent">
                  <Store className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{c.name}</span>
                  <span className="block text-[12px] text-ink-3">
                    {c.contactName} · {c.city}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-ink-4" />
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-center text-[12px] text-ink-3">
          Cada comercio también tiene su enlace directo (por ejemplo <span className="font-mono">{portalHref(clients[0]?.id ?? "")}</span>), que la distribuidora puede compartir.
        </p>
      </div>
    </main>
  );
}
