"use client";

import { Sparkles } from "lucide-react";
import { useConfirm } from "@/components/ui/Modal";
import { DEMO_DATA_VERSION } from "@/lib/domain/constants";
import { useStore } from "@/lib/store/StoreProvider";
import { Button } from "./ui/primitives";

/**
 * Si los datos guardados en este navegador son de una versión anterior de la demo
 * (sin cobranza, zonas, etc.), se ofrece cargar los nuevos datos de ejemplo.
 * Nunca se borra nada sin confirmación.
 */
export function DemoUpdateBanner() {
  const { db, mutate, reset } = useStore();
  const confirm = useConfirm();
  if ((db.settings.dataVersion ?? 1) >= DEMO_DATA_VERSION) return null;

  return (
    <div className="mb-5 flex flex-col gap-3 rounded-xl border border-accent-line bg-accent-soft px-4 py-3 sm:flex-row sm:items-center">
      <Sparkles className="hidden h-5 w-5 shrink-0 text-accent sm:block" />
      <p className="min-w-0 flex-1 text-[13px] text-ink-2">
        <b className="text-ink">Hay datos de ejemplo nuevos.</b> Los de este navegador son de una versión anterior: no tienen cobros, zonas de reparto ni fechas de entrega, así que esas
        secciones se ven vacías.
      </p>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="ghost" onClick={() => mutate((d) => void (d.settings.dataVersion = DEMO_DATA_VERSION), "Se mantienen tus datos")}>
          Mantener mis datos
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={async () => {
            const ok = await confirm({
              title: "Cargar los datos de ejemplo nuevos",
              message: "Se reemplazan los datos guardados en este navegador por los de ejemplo actuales. Si cargaste algo propio, exportá un respaldo antes desde Configuración.",
              confirmLabel: "Cargar datos nuevos",
            });
            if (ok) {
              reset();
              location.reload();
            }
          }}
        >
          Cargar datos nuevos
        </Button>
      </div>
    </div>
  );
}
