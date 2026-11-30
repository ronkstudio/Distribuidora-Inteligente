"use client";

import { Download, FileText, ImageIcon, Paperclip, Trash2, UploadCloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Attachment } from "@/lib/domain/types";
import { ACCEPTED_ATTACHMENTS, fileToAttachment, fmtBytes } from "@/lib/utils/files";
import { attachmentUrl, uploadAttachment } from "@/lib/cloud/storage";
import { cloudError } from "@/lib/cloud/supabase";
import { useCloud } from "@/lib/store/StoreProvider";

/** Dirección para ver o descargar un adjunto: el contenido en la demo, un enlace temporal con cuenta. */
function useFileUrl(a: Attachment, download = false) {
  const [url, setUrl] = useState(a.dataUrl);
  useEffect(() => {
    if (a.dataUrl || !a.path) {
      setUrl(a.dataUrl);
      return;
    }
    let alive = true;
    attachmentUrl(a.path, download ? a.name : undefined)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setUrl(""));
    return () => {
      alive = false;
    };
  }, [a.dataUrl, a.path, a.name, download]);
  return url;
}
import { useToast } from "./ui/Toast";
import { Modal } from "./ui/Modal";
import { cx } from "./ui/primitives";

export function FileDrop({ onFiles, compact, label = "Seleccioná o arrastrá una foto o archivo" }: { onFiles: (a: Attachment[]) => void; compact?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const cloud = useCloud();
  const handle = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const out: Attachment[] = [];
    for (const f of Array.from(files)) {
      try {
        out.push(cloud ? await uploadAttachment(cloud.companyId, f) : await fileToAttachment(f));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `No se pudo subir el archivo: ${cloudError(e)}`);
      }
    }
    setBusy(false);
    if (out.length) onFiles(out);
    if (input.current) input.current.value = "";
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        handle(e.dataTransfer.files);
      }}
      className={cx(
        "flex flex-col items-center justify-center rounded-lg border border-dashed text-center transition-colors",
        compact ? "px-4 py-4" : "px-6 py-10",
        over ? "border-accent bg-accent-soft" : "border-line bg-surface-2",
      )}
    >
      <UploadCloud className={cx("text-ink-4", compact ? "h-5 w-5" : "h-7 w-7")} />
      <p className="mt-2 text-sm font-medium text-ink-2">{busy ? "Procesando…" : label}</p>
      <p className="mt-0.5 text-[12px] text-ink-3">Imágenes (se reducen automáticamente), PDF, TXT o CSV de hasta {cloud ? "10" : "1,5"} MB</p>
      <button type="button" onClick={() => input.current?.click()} className="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink-2 hover:bg-surface-3">
        Elegir archivo
      </button>
      <input ref={input} type="file" accept={ACCEPTED_ATTACHMENTS} multiple className="hidden" onChange={(e) => handle(e.target.files)} />
    </div>
  );
}

export function AttachmentList({ items, onRemove }: { items: Attachment[]; onRemove?: (id: string) => void }) {
  const [view, setView] = useState<Attachment | null>(null);
  if (!items.length) return null;
  return (
    <>
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((a) => (
          <AttachmentRow key={a.id} a={a} onView={() => setView(a)} onRemove={onRemove} />
        ))}
      </ul>
      <Modal open={!!view} onClose={() => setView(null)} title={view?.name ?? ""} size="xl">
        {view && <AttachmentPreview a={view} />}
      </Modal>
    </>
  );
}

function AttachmentRow({ a, onView, onRemove }: { a: Attachment; onView: () => void; onRemove?: (id: string) => void }) {
  const src = useFileUrl(a);
  const href = useFileUrl(a, true);
  return (
    <li className="flex items-center gap-3 rounded-lg border border-line bg-surface p-2">
      <button onClick={onView} className="shrink-0" aria-label={`Ver ${a.name}`}>
        {a.type.startsWith("image/") && src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="h-12 w-12 rounded-md border border-line object-cover" />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-md bg-surface-3 text-ink-3">
            {a.type.startsWith("image/") ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
          </span>
        )}
      </button>
      <div className="min-w-0 flex-1">
        <button onClick={onView} className="block max-w-full truncate text-left text-sm font-medium text-ink hover:text-accent">
          {a.name}
        </button>
        <p className="text-[12px] text-ink-3">{fmtBytes(a.size)}</p>
      </div>
      <a href={href || undefined} download={a.name} className="rounded-md p-1.5 text-ink-4 hover:bg-surface-3 hover:text-ink-2" aria-label="Descargar">
        <Download className="h-4 w-4" />
      </a>
      {onRemove && (
        <button onClick={() => onRemove(a.id)} className="rounded-md p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad" aria-label="Quitar">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

function TextPreview({ a, src, className }: { a: Attachment; src: string; className?: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (a.dataUrl) {
      try {
        setText(decodeURIComponent(escape(atob(a.dataUrl.split(",")[1] ?? ""))));
      } catch {
        setText("(no se pudo mostrar el contenido)");
      }
    } else if (src) {
      fetch(src)
        .then((r) => r.text())
        .then(setText)
        .catch(() => setText("(no se pudo mostrar el contenido)"));
    }
  }, [a.dataUrl, src]);
  return <pre className={cx("max-h-[70vh] overflow-auto rounded-md border border-line bg-surface-2 p-4 text-[13px] whitespace-pre-wrap", className)}>{text || "Cargando…"}</pre>;
}

export function AttachmentPreview({ a, className }: { a: Attachment; className?: string }) {
  const src = useFileUrl(a);
  const href = useFileUrl(a, true);
  if (!src) return <p className="py-10 text-center text-sm text-ink-3">Cargando…</p>;
  if (a.type.startsWith("image/"))
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={a.name} className={cx("mx-auto max-h-[70vh] w-auto rounded-md border border-line", className)} />;
  if (a.type === "application/pdf") return <iframe src={src} title={a.name} className={cx("h-[70vh] w-full rounded-md border border-line", className)} />;
  if (a.type.startsWith("text/") || /\.(txt|csv)$/i.test(a.name)) return <TextPreview a={a} src={src} className={className} />;
  return (
    <div className="flex flex-col items-center py-10 text-sm text-ink-3">
      <Paperclip className="mb-2 h-6 w-6" />
      Vista previa no disponible para este tipo de archivo.
      <a href={href || undefined} download={a.name} className="mt-2 font-medium text-accent hover:underline">
        Descargar
      </a>
    </div>
  );
}

export { ImageIcon };
