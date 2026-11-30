"use client";

import { Mail, MessageCircle, Phone } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/components/ui/primitives";
import { telLink, waLink } from "@/lib/utils/phone";
import { usePortal } from "./PortalContext";

/** Formas de contactar a la distribuidora. Abren WhatsApp, el teléfono o el email: el comercio envía el mensaje. */
export function useContactOptions(subject?: string) {
  const { view } = usePortal();
  const b = view.business;
  const text = `Hola, te escribo de ${view.client.name}.${subject ? ` ${subject}` : ""} `;
  const wa = waLink(b.whatsapp || b.phone, text);
  const tel = telLink(b.phone || b.whatsapp);
  const mail = b.email ? `mailto:${b.email}?subject=${encodeURIComponent(`${view.client.name}${subject ? ` · ${subject}` : ""}`)}` : "";
  return { wa, tel, mail, any: !!(wa || tel || mail), b };
}

function Options({ subject }: { subject?: string }) {
  const { wa, tel, mail, b } = useContactOptions(subject);
  const row = "flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left hover:bg-surface-2";
  return (
    <div className="space-y-2">
      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer" className={row}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ok-soft text-ok">
            <MessageCircle className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">Escribir por WhatsApp</span>
            <span className="block text-[12px] text-ink-3">{b.whatsapp || b.phone}</span>
          </span>
        </a>
      )}
      {tel && (
        <a href={tel} className={row}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-3 text-ink-2">
            <Phone className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">Llamar</span>
            <span className="block text-[12px] text-ink-3">{b.phone || b.whatsapp}</span>
          </span>
        </a>
      )}
      {mail && (
        <a href={mail} className={row}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-3 text-ink-2">
            <Mail className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium">Mandar un email</span>
            <span className="block truncate text-[12px] text-ink-3">{b.email}</span>
          </span>
        </a>
      )}
    </div>
  );
}

/** Botón "Contacto" (en el encabezado) o enlace "¿Algún problema…?" (en un pedido). */
export function ContactButton({ subject, variant = "header" }: { subject?: string; variant?: "header" | "link" }) {
  const [open, setOpen] = useState(false);
  const { any, b } = useContactOptions(subject);
  if (!any) return null;
  return (
    <>
      {variant === "header" ? (
        <button onClick={() => setOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-2.5 text-sm text-ink-2 hover:bg-surface-3" aria-label={`Contactar a ${b.name}`}>
          <MessageCircle className="h-4 w-4" />
          <span className="hidden sm:inline">Contacto</span>
        </button>
      ) : (
        <button onClick={() => setOpen(true)} className={cx("flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-sm font-medium text-ink-2 hover:bg-surface-3 sm:w-auto sm:px-4")}>
          <MessageCircle className="h-4 w-4" /> ¿Algún problema? Escribinos
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={`Contactar a ${b.name}`} description={subject ? `Sobre: ${subject.replace(/\.$/, "")}` : "Por un pedido, un faltante, un pago o lo que necesites."} size="sm">
        <Options subject={subject} />
      </Modal>
    </>
  );
}
