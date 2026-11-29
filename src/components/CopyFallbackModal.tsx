"use client";

import { useEffect, useRef } from "react";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/primitives";

/** Cuando el navegador no deja copiar solo: el texto aparece seleccionado para copiarlo a mano. */
export function CopyFallbackModal({ text, onClose }: { text: string; onClose: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <Modal
      open
      onClose={onClose}
      title="Copiá el texto"
      description="Este navegador no permite copiar automáticamente. El texto ya está seleccionado: copialo (Ctrl+C o mantené apretado en el celular) y pegalo en WhatsApp o en un email."
      footer={<Button onClick={onClose}>Listo</Button>}
    >
      <textarea ref={ref} readOnly value={text} className="h-56 w-full rounded-lg border border-line bg-surface-2 p-3 font-mono text-[12px] text-ink-2" onFocus={(e) => e.currentTarget.select()} />
    </Modal>
  );
}
