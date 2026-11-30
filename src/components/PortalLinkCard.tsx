"use client";

import { Check, Copy, Link2, MessageSquare, ShieldOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { Client } from "@/lib/domain/types";
import { countPortalAccess, revokePortalAccess } from "@/lib/cloud/repository";
import { cloudError, newPortalToken, portalInviteUrl } from "@/lib/cloud/supabase";
import { logAudit } from "@/lib/services/audit";
import { useCloud, useDb, useStore } from "@/lib/store/StoreProvider";
import { copyText } from "@/lib/utils/clipboard";
import { CopyFallbackModal } from "./CopyFallbackModal";
import { useConfirm } from "./ui/Modal";
import { useToast } from "./ui/Toast";
import { Button, Card, CardHeader } from "./ui/primitives";

/**
 * Enlace propio del comercio al portal. Quien lo abre queda habilitado para comprar como
 * ese comercio (sin usuario ni contraseña). Se puede cortar el acceso en cualquier momento.
 */
export function PortalLinkCard({ client }: { client: Client }) {
  const { mutate } = useStore();
  const cloud = useCloud()!;
  const db = useDb();
  const toast = useToast();
  const confirm = useConfirm();
  const [devices, setDevices] = useState<number | null>(null);
  const [copied, setCopied] = useState<"link" | "msg" | null>(null);
  const [manual, setManual] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = client.portalToken ? portalInviteUrl(client.portalToken) : null;

  useEffect(() => {
    countPortalAccess(cloud.companyId, client.id)
      .then(setDevices)
      .catch(() => setDevices(null));
  }, [cloud.companyId, client.id, client.portalToken]);

  const setToken = (token: string, note: string) =>
    mutate((d) => {
      const c = d.clients.find((x) => x.id === client.id)!;
      c.portalToken = token;
      logAudit(d, "cliente", "modificacion", `${c.name}: ${note}`, c.id);
    });

  const copy = async (kind: "link" | "msg") => {
    if (!url) return;
    const first = client.contactName.split(" ")[0] || client.name;
    const text =
      kind === "link"
        ? url
        : `Hola ${first}, te paso el enlace para hacernos los pedidos desde el celular, con tus precios: ${url}\nAbrilo una vez y guardalo en la pantalla de inicio. ${db.settings.businessName}`;
    if (await copyText(text)) {
      setCopied(kind);
      toast.success(kind === "link" ? "Enlace copiado" : "Mensaje copiado: pegalo en WhatsApp");
      setTimeout(() => setCopied(null), 2500);
    } else setManual(text);
  };

  const revoke = async () => {
    const ok = await confirm({
      title: "¿Cortar el acceso de este comercio?",
      message: "Los celulares que ya entraron dejan de ver la tienda y el enlace actual deja de funcionar. Se crea un enlace nuevo para mandarle cuando quieras.",
      confirmLabel: "Cortar acceso",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const token = newPortalToken();
      await revokePortalAccess(cloud.companyId, client.id, token);
      await cloud.reload();
      mutate((d) => logAudit(d, "cliente", "modificacion", `${client.name}: se cortó el acceso al portal y se creó un enlace nuevo`, client.id));
      setDevices(0);
      toast.success("Acceso cortado. Ya podés mandar el enlace nuevo.");
    } catch (e) {
      toast.error(cloudError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card padded={false}>
      <CardHeader
        title="Enlace al portal de compras"
        subtitle={
          url
            ? `Quien lo abra compra como ${client.name}, con sus precios.${devices !== null ? ` ${devices === 0 ? "Todavía nadie lo usó." : devices === 1 ? "Lo usa 1 dispositivo." : `Lo usan ${devices} dispositivos.`}` : ""}`
            : "Mandale su enlace para que haga los pedidos desde el celular, sin usuario ni contraseña."
        }
      />
      <div className="space-y-3 p-5">
        {url ? (
          <>
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2">
              <Link2 className="h-4 w-4 shrink-0 text-ink-4" />
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-2">{url}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" icon={copied === "msg" ? <Check className="h-4 w-4 text-ok" /> : <MessageSquare className="h-4 w-4" />} onClick={() => copy("msg")} variant="primary">
                Copiar mensaje para WhatsApp
              </Button>
              <Button size="sm" icon={copied === "link" ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />} onClick={() => copy("link")}>
                Copiar enlace
              </Button>
              <Button size="sm" variant="ghost" icon={<ShieldOff className="h-4 w-4" />} onClick={revoke} disabled={busy}>
                Cortar acceso
              </Button>
            </div>
          </>
        ) : (
          <Button size="sm" variant="primary" icon={<Link2 className="h-4 w-4" />} onClick={() => setToken(newPortalToken(), "se creó el enlace al portal")} disabled={!client.active}>
            Crear enlace
          </Button>
        )}
      </div>
      {manual !== null && <CopyFallbackModal text={manual} onClose={() => setManual(null)} />}
    </Card>
  );
}
