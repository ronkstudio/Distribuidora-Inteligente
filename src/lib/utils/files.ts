import type { Attachment } from "../domain/types.ts";
import { nowISO, uid } from "./id.ts";

export const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
export const ACCEPTED_ATTACHMENTS = "image/*,application/pdf,text/plain,text/csv,.csv,.txt";

function readAsDataURL(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("No se pudo leer el archivo"));
    r.readAsDataURL(file);
  });
}

/** Reduce una imagen (para no agotar el almacenamiento local). */
export async function resizeImage(file: File, maxSide = 1400, quality = 0.78): Promise<string> {
  const src = await readAsDataURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("Imagen inválida"));
    i.src = src;
  });
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return src;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

/** Convierte un archivo seleccionado en adjunto persistible localmente. */
export async function fileToAttachment(file: File): Promise<Attachment> {
  let dataUrl: string;
  if (file.type.startsWith("image/")) {
    dataUrl = await resizeImage(file);
  } else {
    if (file.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" supera 1,5 MB: en esta versión local solo se guardan archivos livianos.`);
    dataUrl = await readAsDataURL(file);
  }
  const type = dataUrl.startsWith("data:image/jpeg") ? "image/jpeg" : file.type || "application/octet-stream";
  return { id: uid("att"), name: file.name, type, size: Math.round(dataUrl.length * 0.75), dataUrl, addedAt: nowISO() };
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
