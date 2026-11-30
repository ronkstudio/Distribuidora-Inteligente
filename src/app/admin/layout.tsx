"use client";

import { isPlatformAdmin } from "@/lib/cloud/platform";
import {
  Building2,
  BarChart3,
  Cloud,
  CloudUpload,
  ClipboardList,
  FilePlus2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingBag,
  Tags,
  Users,
  Wallet,
  Warehouse,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DemoUpdateBanner } from "@/components/DemoUpdateBanner";
import { Logo } from "@/components/Logo";
import { cx } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/Toast";
import { useCloud, useDb } from "@/lib/store/StoreProvider";
import { CLOUD_ENABLED, leaveDemo } from "@/lib/cloud/supabase";
import { ROLE_LABEL, canSee } from "@/lib/cloud/roles";
import { stockLevel } from "@/lib/services/inventory";
import { orderCode } from "@/lib/utils/format";

const NAV: { href: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean; badge?: "orders" | "stock"; group?: string }[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/pedidos", label: "Pedidos", icon: ClipboardList, badge: "orders" as const },
  { href: "/admin/cargar", label: "Cargar pedido", icon: FilePlus2 },
  { href: "/admin/inventario", label: "Inventario", icon: Warehouse, badge: "stock" as const },
  { href: "/admin/clientes", label: "Clientes", icon: Users, group: "Comercial" },
  { href: "/admin/cobranzas", label: "Cobranzas", icon: Wallet },
  { href: "/admin/productos", label: "Productos", icon: Package },
  { href: "/admin/listas", label: "Listas de precios", icon: Tags },
  { href: "/admin/reportes", label: "Reportes", icon: BarChart3, group: "Gestión" },
  { href: "/admin/historial", label: "Historial", icon: History },
  { href: "/admin/configuracion", label: "Configuración", icon: Settings },
];

/** Cada ítem con el grupo al que pertenece (el título se muestra en el primero visible). */
const NAV_GROUPED = NAV.reduce<{ items: ((typeof NAV)[number] & { section?: string })[]; current?: string }>(
  (acc, n) => {
    const current = n.group ?? acc.current;
    return { items: [...acc.items, { ...n, section: current }], current };
  },
  { items: [] },
).items;

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const db = useDb();
  const cloud = useCloud();
  const pending = db.orders.filter((o) => o.status === "recibido" || o.status === "pendiente_revision").length;
  const stockAlerts = db.products.filter((p) => p.active && stockLevel(p) !== "ok").length;
  return (
    <div className="flex h-full flex-col bg-navy text-white">
      <div className="flex h-16 items-center gap-3 px-5">
        <Logo size={32} inverted />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold">{db.settings.businessName}</p>
          <p className="text-[11px] tracking-wide text-white/50 uppercase">Gestión de pedidos</p>
        </div>
      </div>
      <nav className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Navegación principal">
        {NAV_GROUPED.filter((n) => canSee(cloud?.role, n.href)).map((n, i, list) => {
          const here = pathname.replace(/\/$/, ""); // con trailingSlash la ruta termina en "/"
          const active = n.exact ? here === n.href : here.startsWith(n.href);
          const count = n.badge === "orders" ? pending : n.badge === "stock" ? stockAlerts : 0;
          return (
            <div key={n.href}>
            {n.section && n.section !== list[i - 1]?.section && <p className="px-3 pt-4 pb-1 text-[10px] font-semibold tracking-wider text-white/35 uppercase">{n.group}</p>}
            <Link
              href={n.href}
              onClick={onNavigate}
              className={cx(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                active ? "bg-white/12 font-medium text-white" : "text-white/70 hover:bg-white/6 hover:text-white",
              )}
              aria-current={active ? "page" : undefined}
            >
              <n.icon className={cx("h-4 w-4", active ? "text-white" : "text-white/55")} />
              <span className="flex-1">{n.label}</span>
              {count > 0 && (
                <span className={cx("rounded-full px-1.5 text-[11px] font-semibold tabular", n.badge === "stock" ? "bg-[#f59e0b]/20 text-[#fcd34d]" : "bg-white/15 text-white")}>{count}</span>
              )}
            </Link>
            </div>
          );
        })}
      </nav>
      {cloud ? (
        <div className="border-t border-white/10 p-3">
          <PlatformLink />
          <div className="flex items-center gap-3 rounded-md px-3 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-[13px] font-semibold uppercase">{cloud.email.slice(0, 1)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={cloud.email}>{cloud.email}</p>
              <p className="flex items-center gap-1.5 text-[11px] text-white/50">
                {ROLE_LABEL[cloud.role]} ·
                {cloud.pending > 0 ? (
                  <span className="inline-flex items-center gap-1 text-[#fcd34d]"><CloudUpload className="h-3 w-3" /> Guardando…</span>
                ) : (
                  <span className="inline-flex items-center gap-1"><Cloud className="h-3 w-3" /> Guardado</span>
                )}
              </p>
            </div>
            <button onClick={() => cloud.signOut()} className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white" title="Cerrar sesión" aria-label="Cerrar sesión">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
      <div className="border-t border-white/10 p-3">
        <Link href="/portal" onClick={onNavigate} className="mb-2 flex items-center gap-3 rounded-md px-3 py-2 text-sm text-white/70 hover:bg-white/6 hover:text-white">
          <ShoppingBag className="h-4 w-4 text-white/55" />
          Ver portal de compradores
        </Link>
        <div className="flex items-center gap-3 rounded-md px-3 py-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-[13px] font-semibold">
            {db.settings.contactName
              .split(" ")
              .map((w) => w[0])
              .slice(0, 2)
              .join("")}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{db.settings.contactName}</p>
            <p className="text-[11px] text-white/50">Administrador · acceso demo</p>
          </div>
        </div>
      </div>
      )}
    </div>
  );
}

/** En la demo: deja claro que son datos de ejemplo y cómo volver a la cuenta. */
function DemoModeBanner() {
  return (
    <div className="mb-5 flex flex-col gap-2 rounded-xl border border-warn-line bg-warn-soft px-4 py-2.5 text-[13px] text-warn sm:flex-row sm:items-center">
      <p className="min-w-0 flex-1">
        <b>Estás en la demo.</b> Son datos de ejemplo guardados solo en este navegador; no pasan a tu cuenta.
      </p>
      <button
        onClick={() => {
          leaveDemo();
          window.location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ingresar/`);
        }}
        className="shrink-0 self-start rounded-md bg-surface px-3 py-1.5 font-medium text-ink shadow-sm hover:bg-surface-2 sm:self-auto"
      >
        Ir a mi distribuidora
      </button>
    </div>
  );
}

/** Acceso al panel de la plataforma, solo para quien la administra. */
function PlatformLink() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    const cached = sessionStorage.getItem("dc-plataforma");
    if (cached) return setAdmin(cached === "1");
    isPlatformAdmin()
      .then((v) => {
        sessionStorage.setItem("dc-plataforma", v ? "1" : "0");
        setAdmin(v);
      })
      .catch(() => {});
  }, []);
  if (!admin) return null;
  return (
    <Link href="/plataforma" className="mb-1 flex items-center gap-2 rounded-md px-3 py-2 text-[13px] text-white/75 hover:bg-white/10 hover:text-white">
      <Building2 className="h-4 w-4" /> Panel de la plataforma
    </Link>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const db = useDb();
  const cloud = useCloud();
  const toast = useToast();
  useEffect(() => setOpen(false), [pathname]);

  // Aviso cuando entra un pedido por el portal (llega sincronizado desde otra pestaña o ventana).
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(db.orders.map((o) => o.id));
    const prev = known.current;
    const fresh = prev ? db.orders.filter((o) => !prev.has(o.id)) : [];
    // Muchos pedidos "nuevos" de golpe = se restauraron o reemplazaron los datos: no se avisa.
    if (prev && fresh.length <= 3) {
      for (const o of fresh) {
        if (o.channel === "portal") {
          const name = db.clients.find((c) => c.id === o.clientId)?.name ?? "un comercio";
          toast.info(`Nuevo pedido de ${name} por el portal (${orderCode(o.number)})`);
        }
      }
    }
    known.current = ids;
  }, [db.orders, db.clients, toast]);

  return (
    <div className="min-h-screen bg-surface-2">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Barra superior en móvil/tablet */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden">
        <button onClick={() => setOpen(true)} className="-ml-1 rounded-md p-1.5 text-ink-2 hover:bg-surface-3" aria-label="Abrir menú">
          <Menu className="h-5 w-5" />
        </button>
        <Logo size={26} />
        <span className="truncate text-sm font-semibold">{db.settings.businessName}</span>
      </header>

      {open && (
        <div className="animate-fade fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button onClick={() => setOpen(false)} className="absolute top-4 right-3 rounded-md p-1 text-white/70 hover:text-white" aria-label="Cerrar menú">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <main className="lg:pl-64">
        <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {!cloud && CLOUD_ENABLED && <DemoModeBanner />}
          {!cloud && <DemoUpdateBanner />}
          {canSee(cloud?.role, pathname) ? (
            children
          ) : (
            <div className="mx-auto mt-16 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
              <p className="font-semibold">Esta sección no es para tu rol</p>
              <p className="mt-1 text-sm text-ink-3">Tu rol es {ROLE_LABEL[cloud!.role]}. Si necesitás entrar, pedíselo al dueño de la distribuidora.</p>
              <Link href="/admin" className="mt-4 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white">
                Ir al inicio
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
