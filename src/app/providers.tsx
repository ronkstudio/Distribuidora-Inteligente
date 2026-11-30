"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmProvider } from "@/components/ui/Modal";
import { ToastProvider } from "@/components/ui/Toast";
import { CloudStoreProvider, StoreProvider } from "@/lib/store/StoreProvider";
import { panelMode } from "@/lib/cloud/supabase";

/**
 * El panel (/admin, /imprimir) usa los datos de la distribuidora en la nube si el
 * usuario ingresó con su cuenta; si no, los datos de ejemplo del navegador.
 * El resto (portada, portal de demostración) siempre usa los datos de ejemplo.
 */
function DataProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const panel = /^\/(admin|imprimir)(\/|$)/.test(pathname);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    // La app arrancó: la recuperación de versión vieja (layout) ya no hace falta.
    (window as unknown as { __diListo?: boolean }).__diListo = true;
  }, []);
  if (!mounted) {
    // Hasta saber de dónde vienen los datos no se muestra nada (evita ver un instante la demo).
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-2 text-sm text-ink-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }
  if (panel && panelMode() === "nube") return <CloudStoreProvider key="nube">{children}</CloudStoreProvider>;
  return <StoreProvider key="demo">{children}</StoreProvider>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <DataProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </DataProvider>
    </ToastProvider>
  );
}
