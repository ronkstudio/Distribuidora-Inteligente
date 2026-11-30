"use client";

import { Clock, Mail, MapPin, MessageCircle, Phone, Truck, User } from "lucide-react";
import { useState } from "react";
import { Logo } from "@/components/Logo";
import { Modal } from "@/components/ui/Modal";
import { fmtDeadline, fmtDeliveryDay } from "@/lib/services/delivery";
import { telLink, waLink } from "@/lib/utils/phone";
import { usePortal } from "./PortalContext";

/** Enlaces de contacto. Abren WhatsApp, el teléfono, el email o el mapa: el comercio decide qué enviar. */
function useContact(subject?: string) {
  const { view } = usePortal();
  const b = view.business;
  const text = `Hola, te escribo de ${view.client.name}.${subject ? ` ${subject}` : ""} `;
  return {
    view,
    b,
    wa: waLink(b.whatsapp || b.phone, text),
    tel: telLink(b.phone || b.whatsapp),
    mail: b.email ? `mailto:${b.email}?subject=${encodeURIComponent(`${view.client.name}${subject ? ` · ${subject.replace(/\.$/, "")}` : ""}`)}` : "",
    map: b.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}` : "",
  };
}

function InfoRow({ icon, label, children, href, external }: { icon: React.ReactNode; label: string; children: React.ReactNode; href?: string; external?: boolean }) {
  const body = (
    <>
      <span className="mt-0.5 shrink-0 text-ink-3">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11px] tracking-wide text-ink-3 uppercase">{label}</span>
        <span className={href ? "block break-words text-sm font-medium text-accent" : "block break-words text-sm text-ink"}>{children}</span>
      </span>
    </>
  );
  return href ? (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
      {body}
    </a>
  ) : (
    <div className="flex items-start gap-3 px-2 py-2">{body}</div>
  );
}

function ContactSheet({ subject }: { subject?: string }) {
  const { view, b, wa, tel, mail, map } = useContact(subject);
  return (
    <div>
      <div className="flex items-center gap-3">
        <Logo size={40} />
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{b.name}</p>
          {b.contactName && <p className="text-[13px] text-ink-3">Responsable: {b.contactName}</p>}
        </div>
      </div>

      {(wa || tel) && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-ok text-sm font-medium text-white hover:opacity-90">
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
          )}
          {tel && (
            <a href={tel} className={`flex h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium text-ink-2 hover:bg-surface-2 ${wa ? "" : "col-span-2"}`}>
              <Phone className="h-4 w-4" /> Llamar
            </a>
          )}
        </div>
      )}

      <div className="mt-3 divide-y divide-line-2 rounded-xl border border-line">
        {b.phone && (
          <InfoRow icon={<Phone className="h-4 w-4" />} label="Teléfono" href={tel || undefined}>
            {b.phone}
          </InfoRow>
        )}
        {b.whatsapp && (
          <InfoRow icon={<MessageCircle className="h-4 w-4" />} label="WhatsApp" href={wa || undefined} external>
            {b.whatsapp}
          </InfoRow>
        )}
        {b.email && (
          <InfoRow icon={<Mail className="h-4 w-4" />} label="Email" href={mail}>
            {b.email}
          </InfoRow>
        )}
        {b.address && (
          <InfoRow icon={<MapPin className="h-4 w-4" />} label="Dirección" href={map} external>
            {b.address}
          </InfoRow>
        )}
        {b.hours && (
          <InfoRow icon={<Clock className="h-4 w-4" />} label="Horario de atención">
            {b.hours.split(" · ").map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </InfoRow>
        )}
        {view.delivery && (
          <InfoRow icon={<Truck className="h-4 w-4" />} label={`Reparto · ${view.delivery.zone}`}>
            Próximo: {fmtDeliveryDay(view.delivery.date)}. Pedí hasta el {fmtDeadline(view.delivery.deadline)}.
          </InfoRow>
        )}
        {b.contactName && !b.phone && !b.whatsapp && (
          <InfoRow icon={<User className="h-4 w-4" />} label="Responsable">
            {b.contactName}
          </InfoRow>
        )}
      </div>
    </div>
  );
}

/** Botón "Contacto" (en el encabezado) o "¿Algún problema? Escribinos" (en un pedido). */
export function ContactButton({ subject, variant = "header" }: { subject?: string; variant?: "header" | "link" }) {
  const [open, setOpen] = useState(false);
  const { b } = useContact(subject);
  return (
    <>
      {variant === "header" ? (
        <button onClick={() => setOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-2.5 text-sm text-ink-2 hover:bg-surface-3" aria-label={`Contacto de ${b.name}`}>
          <Phone className="h-4 w-4" />
          <span className="hidden sm:inline">Contacto</span>
        </button>
      ) : (
        <button onClick={() => setOpen(true)} className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-sm font-medium text-ink-2 hover:bg-surface-3 sm:w-auto sm:px-4">
          <MessageCircle className="h-4 w-4" /> ¿Algún problema? Escribinos
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Contacto" description={subject ? subject.replace(/\.$/, "") : undefined} size="sm">
        <ContactSheet subject={subject} />
      </Modal>
    </>
  );
}
