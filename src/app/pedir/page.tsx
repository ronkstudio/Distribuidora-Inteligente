"use client";

import { Store } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CLOUD_ENABLED, cloudError, cloudPortalHref, portalAccess, savePortalAccess, supabase } from "@/lib/cloud/supabase";

/**
 * Enlace propio de cada comercio (/pedir/?t=…). Lo genera la distribuidora y lo manda
 * por WhatsApp o lo imprime. Al abrirlo, el celular queda habilitado para comprar como
 * ese comercio, sin usuario ni contraseña. La distribuidora puede cortar el acceso.
 */
function Join() {
  const token = useSearchParams().get("t") ?? "";
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!CLOUD_ENABLED) {
      setError("Este enlace todavía no funciona: la distribuidora no terminó de configurar el sistema.");
      return;
    }
    if (token.length < 32) {
      setError("El enlace está incompleto. Copialo entero desde el mensaje de tu distribuidora.");
      return;
    }
    (async () => {
      try {
        const sb = supabase();
        const { data } = await sb.auth.getSession();
        if (!data.session) {
          const { error } = await sb.auth.signInAnonymously();
          if (error) throw error;
        }
        const { data: rows, error } = await sb.rpc("portal_unirse", { p_token: token });
        if (error) throw error;
        const r = (rows as { company_id: string; client_id: string; client_name: string; company_name: string }[])[0];
        const access = { companyId: r.company_id, clientId: r.client_id, clientName: r.client_name, companyName: r.company_name };
        savePortalAccess(access);
        router.replace(cloudPortalHref(access));
      } catch (e) {
        setError(cloudError(e));
      }
    })();
  }, [token, router]);

  const saved = typeof window !== "undefined" ? portalAccess() : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-2 p-6">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Store className="h-5 w-5" />
        </span>
        {error ? (
          <>
            <p className="mt-4 text-base font-semibold">No pudimos abrir tu tienda</p>
            <p className="mt-1 text-sm text-ink-3">{error}</p>
            {saved && (
              <button onClick={() => router.replace(cloudPortalHref(saved))} className="mt-4 h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white">
                Ir a {saved.clientName}
              </button>
            )}
          </>
        ) : (
          <>
            <p className="mt-4 text-base font-semibold">Abriendo tu tienda…</p>
            <p className="mt-1 text-sm text-ink-3">Un momento.</p>
          </>
        )}
      </div>
    </main>
  );
}

export default function Pedir() {
  return (
    <Suspense>
      <Join />
    </Suspense>
  );
}
