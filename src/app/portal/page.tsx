"use client";

import { ArrowLeft, ChevronRight, Info, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LAST_CLIENT_KEY } from "@/components/portal/PortalContext";
import { Logo } from "@/components/Logo";
import { useDb } from "@/lib/store/StoreProvider";
import { portalHref } from "@/lib/routes";
import { CLOUD_ENABLED, cloudPortalHref, panelMode, portalAccess, type PortalAccess as CloudAccess } from "@/lib/cloud/supabase";

export default function PortalAccess() {
  const db = useDb();
  const clients = db.clients.filter((c) => c.active);
  const router = useRouter();
  const [lastId, setLastId] = useState<string | null>(null);
  const [cloud, setCloud] = useState<CloudAccess | null>(null);
  // Fuera de la demo, el portal solo se abre con el enlace propio de cada comercio.
  const [demo] = useState(() => !CLOUD_ENABLED || panelMode() === "demo");
  useEffect(() => {
    // Comercio que entró con el enlace de su distribuidora: su tienda real va primero.
    const a = portalAccess();
    if (a) {
      if (window.matchMedia("(display-mode: standalone)").matches) {
        router.replace(cloudPortalHref(a));
        return;
      }
      setCloud(a);
    }
    const id = localStorage.getItem(LAST_CLIENT_KEY);
    if (!id || !db.clients.some((c) => c.id === id && c.active)) return;
    // Abierta como app instalada: entra directo a la tienda del comercio.
    if (window.matchMedia("(display-mode: standalone)").matches) router.replace(portalHref(id));
    else setLastId(id);
  }, [db.clients, router]);
  const last = lastId ? clients.find((c) => c.id === lastId) : undefined;
  if (!demo) {
    return (
      <main className="min-h-screen bg-surface-2">
        <div className="mx-auto max-w-md px-5 py-14">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-5 text-xl font-semibold">Portal de compras</h1>
          {cloud ? (
            <Link href={cloudPortalHref(cloud)} className="mt-6 flex items-center gap-3 rounded-xl bg-accent px-4 py-3.5 text-white hover:bg-accent-hover">
              <Store className="h-5 w-5" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-white/70">Tu tienda en {cloud.companyName}</span>
                <span className="block truncate font-medium">{cloud.clientName}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-white/70" />
            </Link>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-ink-3">
              Para comprar, abrí el enlace que te mandó tu distribuidora. Lo abrís una vez en este celular y después entrás directo desde acá o desde la pantalla de inicio.
            </p>
          )}
          <p className="mt-10 text-[13px] text-ink-3">
            ¿Querés ver cómo funciona?{" "}
            <Link href="/demo" className="font-medium text-accent hover:underline">
              Mirá la demo
            </Link>
          </p>
        </div>
      </main>
    );
  }
  return (
    <main className="min-h-screen bg-surface-2">
      <div className="mx-auto max-w-md px-5 py-10">
        <Link href="/demo" className="mb-8 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" /> Inicio de la demo
        </Link>
        <div className="flex items-center gap-3">
          <Logo size={44} />
          <div>
            <p className="text-lg font-semibold">{db.settings.businessName}</p>
            <p className="text-[13px] text-ink-3">Portal de pedidos para comercios</p>
          </div>
        </div>
        {cloud && (
          <Link href={cloudPortalHref(cloud)} className="mt-8 flex items-center gap-3 rounded-xl bg-accent px-4 py-3.5 text-white hover:bg-accent-hover">
            <Store className="h-5 w-5" />
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] text-white/70">Tu tienda en {cloud.companyName}</span>
              <span className="block truncate font-medium">{cloud.clientName}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-white/70" />
          </Link>
        )}
        {last && (
          <Link href={portalHref(last.id)} className="mt-8 flex items-center gap-3 rounded-xl bg-navy px-4 py-3.5 text-white hover:bg-navy-2">
            <Store className="h-5 w-5" />
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] text-white/60">Seguir como</span>
              <span className="block truncate font-medium">{last.name}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-white/60" />
          </Link>
        )}
        <h1 className="mt-8 text-xl font-semibold">¿Con qué comercio querés ingresar?</h1>
        <div className="mt-3 flex gap-2 rounded-lg border border-warn-line bg-warn-soft px-3 py-2.5 text-[13px] leading-snug text-warn">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Acceso de demostración: no hay contraseña ni autenticación real. Cada comercio ve solo su catálogo, sus precios y sus pedidos.</p>
        </div>
        <ul className={`mt-4 overflow-hidden rounded-xl border border-line bg-surface${clients.length ? "" : " hidden"}`}>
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
        {clients.length === 0 ? (
          <p className="mt-4 rounded-xl border border-line bg-surface px-4 py-6 text-center text-sm text-ink-3">Todavía no hay comercios cargados. La distribuidora los agrega desde el panel, en Clientes.</p>
        ) : (
          <p className="mt-4 text-center text-[12px] text-ink-3">
            Cada comercio también tiene su enlace directo (por ejemplo <span className="font-mono">{portalHref(clients[0].id)}</span>), que la distribuidora puede compartir.
          </p>
        )}
      </div>
    </main>
  );
}
