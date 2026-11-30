"use client";

import { ClipboardList, Home, LayoutGrid, LogOut, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/Logo";
import { PortalProvider, usePortal } from "@/components/portal/PortalContext";
import { CloudPortalBackend, DemoPortalBackend, usePortalActions } from "@/components/portal/PortalBackend";
import { InstallPrompt } from "@/components/portal/InstallPrompt";
import { ContactButton } from "@/components/portal/ContactButton";
import { cx } from "@/components/ui/primitives";
import { fmtMoney } from "@/lib/utils/format";

function Shell({ children }: { children: React.ReactNode }) {
  const { view, count, total, link } = usePortal();
  const { cloud } = usePortalActions();
  const pathname = usePathname();
  const nav = [
    { path: "", href: link(""), label: "Inicio", icon: Home },
    { path: "/catalogo", href: link("/catalogo"), label: "Catálogo", icon: LayoutGrid },
    { path: "/carrito", href: link("/carrito"), label: "Carrito", icon: ShoppingCart, badge: count },
    { path: "/pedidos", href: link("/pedidos"), label: "Mis pedidos", icon: ClipboardList },
  ];
  // pathname no incluye la consulta (?c=…): se compara solo la ruta.
  const here = pathname.replace(/\/$/, "");
  const isActive = (n: (typeof nav)[number]) => here === `/portal/tienda${n.path}`;
  const showCartBar = count > 0 && here !== "/portal/tienda/carrito" && here !== "/portal/tienda/pedido";

  return (
    <div className="min-h-screen bg-surface-2 pb-24 md:pb-10">
      {cloud ? (
        <div className="bg-navy px-4 py-1.5 text-center text-[11px] text-white/75">Comprando como {view.client.name}</div>
      ) : (
        <div className="bg-navy px-4 py-1.5 text-center text-[11px] text-white/75">
          Demo: {view.client.name} · sin autenticación real ·{" "}
          <Link href="/portal" className="underline hover:text-white">
            cambiar comercio
          </Link>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <Link href={link("")} className="flex min-w-0 items-center gap-2.5">
            <Logo size={30} />
            <span className="truncate text-[15px] font-semibold">{view.business.name}</span>
          </Link>
          <nav className="ml-6 hidden items-center gap-1 md:flex">
            {nav.slice(0, 2).concat(nav.slice(3)).map((n) => (
              <Link key={n.href} href={n.href} className={cx("rounded-md px-3 py-1.5 text-sm", isActive(n) ? "bg-surface-3 font-medium text-ink" : "text-ink-3 hover:text-ink")}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ContactButton />
            <Link href={link(`/carrito`)} className="relative flex h-9 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-medium text-white hover:bg-accent-hover">
              <ShoppingCart className="h-4 w-4" />
              <span className="tabular hidden sm:inline">{fmtMoney(total)}</span>
              {count > 0 && <span className="tabular rounded-full bg-white/25 px-1.5 text-[12px]">{count}</span>}
            </Link>
            {!cloud && (
              <Link href="/portal" className="hidden rounded-md p-2 text-ink-3 hover:bg-surface-3 sm:block" title="Salir" aria-label="Salir">
                <LogOut className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5 md:py-8">
        <InstallPrompt />
        {children}
      </main>

      {showCartBar && (
        <Link href={link(`/carrito`)} className="fixed inset-x-3 bottom-[72px] z-30 flex items-center justify-between rounded-xl bg-navy px-4 py-3 text-white shadow-[var(--shadow-pop)] md:hidden">
          <span className="text-sm">
            {count} {count === 1 ? "unidad" : "unidades"} en el carrito
          </span>
          <span className="tabular text-sm font-semibold">Ver carrito · {fmtMoney(total)}</span>
        </Link>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Navegación del portal">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className={cx("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", isActive(n) ? "font-medium text-accent" : "text-ink-3")}>
            <n.icon className="h-5 w-5" />
            {n.label}
            {!!n.badge && <span className="tabular absolute top-1 left-1/2 ml-2 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">{n.badge}</span>}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function PortalRoot({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const clientId = params.get("c") ?? "";
  // "e": distribuidora real (el comercio entró por su enlace). Sin "e": portal de demostración.
  const companyId = params.get("e");
  if (companyId) {
    return (
      <CloudPortalBackend
        companyId={companyId}
        clientId={clientId}
        fallback={(msg) => (
          <div className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-base font-semibold">No pudimos abrir tu tienda</p>
            <p className="max-w-sm text-sm text-ink-3">{msg}</p>
          </div>
        )}
      >
        <PortalProvider clientId={clientId} companyId={companyId} fallback={<p className="p-6 text-center text-sm">Este comercio no está activo.</p>}>
          <Shell>{children}</Shell>
        </PortalProvider>
      </CloudPortalBackend>
    );
  }
  return (
    <DemoPortalBackend>
    <PortalProvider
      clientId={clientId}
      fallback={
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-base font-semibold">Este enlace de cliente no es válido o el comercio está inactivo.</p>
          <Link href="/portal" className="text-sm font-medium text-accent hover:underline">
            Elegir un comercio
          </Link>
        </div>
      }
    >
      <Shell>{children}</Shell>
    </PortalProvider>
    </DemoPortalBackend>
  );
}

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <PortalRoot>{children}</PortalRoot>
    </Suspense>
  );
}
