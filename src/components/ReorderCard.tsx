"use client";

import { Check, Copy, Phone, Repeat } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { reorderSignals, type ReorderSignal } from "@/lib/services/stats";
import { useCloud, useDb } from "@/lib/store/StoreProvider";
import { portalInviteUrl } from "@/lib/cloud/supabase";
import { clientHref, portalHref } from "@/lib/routes";
import { fmtMoney0 } from "@/lib/utils/format";
import { copyText } from "@/lib/utils/clipboard";
import { CopyFallbackModal } from "./CopyFallbackModal";
import { Badge, Card, CardHeader } from "./ui/primitives";

/** Enlace absoluto al portal del cliente (respeta el subdirectorio donde esté publicada la app). */
function portalUrl(clientId: string) {
  const { origin, pathname } = window.location;
  const base = pathname.split("/admin")[0];
  return `${origin}${base}${portalHref(clientId)}`;
}

/**
 * Clientes que, por su frecuencia habitual, ya deberían haber pedido.
 * El mensaje se copia para enviarlo a mano (no hay envíos automáticos).
 */
export function ReorderCard() {
  const db = useDb();
  const cloud = useCloud();
  const toast = useToast();
  const signals = useMemo(() => reorderSignals(db), [db]);
  const [copied, setCopied] = useState<string | null>(null);
  const [manualCopy, setManualCopy] = useState<string | null>(null);

  const copy = async (s: ReorderSignal) => {
    const first = s.contactName.split(" ")[0];
    // Con datos en la nube, el enlace es el propio del comercio (si ya tiene uno).
    const token = db.clients.find((c) => c.id === s.clientId)?.portalToken;
    const url = cloud ? (token ? portalInviteUrl(token) : null) : portalUrl(s.clientId);
    const text = `Hola ${first}, ¿cómo estás? Te escribimos de ${db.settings.businessName}. Hace ${s.daysSince} días que no recibimos tu pedido. ¿Te preparamos lo de siempre?${url ? ` Podés pedir directo desde acá: ${url}` : ""}`;
    if (await copyText(text)) {
      setCopied(s.clientId);
      toast.success("Mensaje copiado: pegalo en WhatsApp o en un email");
      setTimeout(() => setCopied(null), 2500);
    } else setManualCopy(text);
  };

  return (
    <Card padded={false}>
      <CardHeader title="Clientes para contactar" subtitle="Según cada cuánto suelen pedir" />
      {signals.length === 0 ? (
        <p className="px-5 py-6 text-sm text-ink-3">Todos los clientes habituales pidieron a tiempo.</p>
      ) : (
        <ul className="divide-y divide-line-2">
          {signals.slice(0, 6).map((s) => (
            <li key={s.clientId} className="px-5 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={clientHref(s.clientId)} className="text-sm font-medium hover:text-accent hover:underline">
                    {s.name}
                  </Link>
                  <p className="text-[12px] text-ink-3">
                    Pide cada {s.frequencyDays} días · último hace {s.daysSince} · ~{fmtMoney0(s.average)}
                  </p>
                </div>
                {s.kind === "atrasado" ? <Badge tone="orange">Atrasado</Badge> : <Badge tone="blue">Le toca hoy</Badge>}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2">
                  <Phone className="h-3 w-3" /> Llamar
                </a>
                <button onClick={() => copy(s)} className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2">
                  {copied === s.clientId ? <Check className="h-3 w-3 text-ok" /> : <Copy className="h-3 w-3" />} Copiar mensaje
                </button>
                <Link href={`/admin/cargar/?repetir=${s.lastOrderId}`} className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2">
                  <Repeat className="h-3 w-3" /> Cargar lo de siempre
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {manualCopy !== null && <CopyFallbackModal text={manualCopy} onClose={() => setManualCopy(null)} />}
    </Card>
  );
}
