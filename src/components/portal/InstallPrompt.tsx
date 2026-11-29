"use client";

import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "dc-instalar-descartado";

/**
 * Sugerencia para instalar el portal como app (Android/Chrome).
 * Solo aparece si el navegador lo permite y el usuario no lo descartó.
 */
export function InstallPrompt() {
  const [evt, setEvt] = useState<InstallEvent | null>(null);

  useEffect(() => {
    if (localStorage.getItem(DISMISS_KEY)) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!evt) return null;
  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setEvt(null);
  };

  return (
    <div className="mb-4 flex items-center gap-3 rounded-xl border border-accent-line bg-accent-soft px-4 py-3">
      <Download className="h-5 w-5 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[13px] text-ink-2">
        <b className="text-ink">Tené el portal a mano.</b> Instalalo en tu celular y pedí con un toque.
      </p>
      <button
        onClick={async () => {
          await evt.prompt();
          await evt.userChoice;
          dismiss();
        }}
        className="h-8 shrink-0 rounded-lg bg-accent px-3 text-[13px] font-medium text-white"
      >
        Instalar
      </button>
      <button onClick={dismiss} className="rounded p-1 text-ink-3 hover:text-ink" aria-label="No mostrar más">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
