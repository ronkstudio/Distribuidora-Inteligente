"use client";

import type { Attachment } from "../domain/types.ts";
import { nowISO, uid } from "../utils/id.ts";
import { resizeImage } from "../utils/files.ts";
import { supabase } from "./supabase.ts";

/** Límite de adjuntos con cuenta (el bucket "adjuntos" rechaza más). */
export const CLOUD_MAX_FILE_BYTES = 10 * 1024 * 1024;

async function blobFromDataUrl(dataUrl: string) {
  return (await fetch(dataUrl)).blob();
}

function safeName(name: string) {
  const clean = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean.slice(-80) || "archivo";
}

/**
 * Sube la foto de un producto (ya reducida) al bucket público y devuelve su dirección.
 * Cada subida tiene un nombre nuevo: así no se ve una versión vieja guardada en caché.
 */
export async function uploadProductImage(companyId: string, dataUrl: string): Promise<string> {
  const sb = supabase();
  const path = `${companyId}/${uid("img")}.jpg`;
  const { error } = await sb.storage.from("productos").upload(path, await blobFromDataUrl(dataUrl), { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return sb.storage.from("productos").getPublicUrl(path).data.publicUrl;
}

/** Sube un adjunto al bucket privado. En la base queda solo la ruta, no el contenido. */
export async function uploadAttachment(companyId: string, file: File): Promise<Attachment> {
  const id = uid("att");
  let body: Blob = file;
  let type = file.type || "application/octet-stream";
  let name = file.name;
  if (file.type.startsWith("image/") && file.type !== "image/heic") {
    body = await blobFromDataUrl(await resizeImage(file));
    type = "image/jpeg";
  } else if (file.size > CLOUD_MAX_FILE_BYTES) {
    throw new Error(`"${file.name}" supera 10 MB`);
  }
  if (type === "image/jpeg" && !/\.jpe?g$/i.test(name)) name = `${name.replace(/\.[^.]+$/, "")}.jpg`;
  const path = `${companyId}/${id}-${safeName(name)}`;
  const { error } = await supabase().storage.from("adjuntos").upload(path, body, { contentType: type, upsert: false });
  if (error) throw error;
  return { id, name, type, size: body.size, dataUrl: "", path, addedAt: nowISO() };
}

const cache = new Map<string, { url: string; until: number }>();

/** Enlace temporal (1 hora) para ver o descargar un adjunto privado. */
export async function attachmentUrl(path: string, download?: string): Promise<string> {
  const key = `${path}|${download ?? ""}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data, error } = await supabase().storage.from("adjuntos").createSignedUrl(path, 3600, download ? { download } : undefined);
  if (error) throw error;
  cache.set(key, { url: data.signedUrl, until: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}
