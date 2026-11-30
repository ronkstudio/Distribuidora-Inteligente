"use client";

import { AlertTriangle, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, cx } from "./primitives";

/**
 * Ventanas abiertas a la vez. El desplazamiento de la página se bloquea con la primera y se
 * libera con la última, en cualquier orden (antes, cerrar dos ventanas fuera de orden podía
 * dejar la página sin poder moverse).
 */
let openModals = 0;
function lockScroll() {
  if (openModals++ === 0) document.body.style.overflow = "hidden";
  return () => {
    if (--openModals === 0) document.body.style.overflow = "";
  };
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const ref = useRef<HTMLDivElement>(null);
  // onClose en una ref: el efecto (foco inicial, Escape) solo corre al abrir, no en cada render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    setTimeout(() => ref.current?.querySelector<HTMLElement>("input,select,textarea,button[data-autofocus]")?.focus(), 30);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
    };
  }, [open]);
  if (!open || typeof document === "undefined") return null;
  const w = { sm: "sm:max-w-md", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" }[size];
  // Se dibuja directo en <body>: si la ventana vive dentro de un encabezado con desenfoque
  // (backdrop-filter), "fixed" quedaría encerrado en ese encabezado y la página se trabaría.
  return createPortal(
    <div className="animate-fade fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" className={cx("flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-surface shadow-[var(--shadow-pop)] sm:rounded-xl", w)}>
        <div className="flex items-start justify-between gap-4 border-b border-line-2 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
          </div>
          <button onClick={onClose} className="-mr-1 rounded-md p-1 text-ink-4 hover:bg-surface-3 hover:text-ink-2" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line-2 bg-surface-2 px-5 py-3 sm:rounded-b-xl">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}
type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>;
const Ctx = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback<ConfirmFn>((o) => new Promise((resolve) => setState({ ...o, resolve })), []);
  const close = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        size="sm"
        title={
          <span className="flex items-center gap-2">
            {state?.danger && <AlertTriangle className="h-4 w-4 text-bad" />}
            {state?.title}
          </span>
        }
        footer={
          <>
            <Button onClick={() => close(false)}>{state?.cancelLabel ?? "Volver"}</Button>
            <Button data-autofocus variant={state?.danger ? "danger" : "primary"} onClick={() => close(true)} className={state?.danger ? "!bg-bad !text-white" : ""}>
              {state?.confirmLabel ?? "Confirmar"}
            </Button>
          </>
        }
      >
        <div className="text-sm leading-relaxed text-ink-2">{state?.message}</div>
      </Modal>
    </Ctx.Provider>
  );
}

export function useConfirm() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useConfirm fuera de ConfirmProvider");
  return v;
}
