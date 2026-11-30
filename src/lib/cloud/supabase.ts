"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Conexión a Supabase. La URL y la llave pública (publishable/anon) se fijan al
 * compilar; pueden estar en la página porque la seguridad la ponen las reglas de la
 * base (RLS). Sin ellas, la app funciona solo como demo.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const CLOUD_ENABLED = Boolean(url && key);

/** Subdirectorio donde está publicada la app ("" en local). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!CLOUD_ENABLED) throw new Error("La versión con cuentas no está configurada");
  client ??= createClient(url!, key!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  return client;
}

/** Dirección absoluta dentro de la app: absoluteUrl("/pedir/?t=…"). */
export function absoluteUrl(path: string) {
  return `${window.location.origin}${BASE_PATH}${path}`;
}

/* ----------------- Qué datos usa este navegador para el panel ----------------- */

const MODE_KEY = "dc-modo";
const COMPANY_KEY = "dc-distribuidora";

/**
 * "nube" (lo normal): el panel trabaja con la distribuidora de la cuenta y pide ingresar.
 * "demo": datos de ejemplo de este navegador; solo si se eligió desde la página de la demo.
 */
export function panelMode(): "nube" | "demo" {
  if (!CLOUD_ENABLED || typeof window === "undefined") return "demo";
  return window.localStorage.getItem(MODE_KEY) === "demo" ? "demo" : "nube";
}

export function enterCloud(companyId: string) {
  window.localStorage.setItem(MODE_KEY, "nube");
  window.localStorage.setItem(COMPANY_KEY, companyId);
}

export function enterDemo() {
  window.localStorage.setItem(MODE_KEY, "demo");
}

export function leaveDemo() {
  window.localStorage.setItem(MODE_KEY, "nube");
}

export function savedCompany() {
  return window.localStorage.getItem(COMPANY_KEY);
}

/* ----------------- Comercio que entró por su enlace ----------------- */

const PORTAL_KEY = "dc-portal-nube";

export interface PortalAccess {
  companyId: string;
  clientId: string;
  clientName: string;
  companyName: string;
}

export function savePortalAccess(a: PortalAccess) {
  window.localStorage.setItem(PORTAL_KEY, JSON.stringify(a));
}

export function portalAccess(): PortalAccess | null {
  try {
    const raw = window.localStorage.getItem(PORTAL_KEY);
    return raw ? (JSON.parse(raw) as PortalAccess) : null;
  } catch {
    return null;
  }
}

/** Ruta del portal de un comercio con datos en la nube (lleva la distribuidora en "e"). */
export function cloudPortalHref(a: Pick<PortalAccess, "companyId" | "clientId">, path = "") {
  const [p, q] = path.split("?");
  return `/portal/tienda${p}/?c=${encodeURIComponent(a.clientId)}&e=${encodeURIComponent(a.companyId)}${q ? `&${q}` : ""}`;
}

/** Clave para el enlace de un comercio: 40 caracteres al azar (no se puede adivinar). */
export function newPortalToken() {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function portalInviteUrl(token: string) {
  return absoluteUrl(`/pedir/?t=${token}`);
}

/** Mensaje legible para errores de Supabase. */
export function cloudError(e: unknown): string {
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code === "DI409") return "Otra persona cambió estos datos al mismo tiempo";
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (/Invalid login credentials/i.test(m)) return "Email o contraseña incorrectos";
  if (/Email not confirmed/i.test(m)) return "Todavía no confirmaste tu email: revisá tu casilla";
  if (/User already registered/i.test(m)) return "Ya hay una cuenta con ese email: ingresá con tu contraseña";
  if (/Password should be at least/i.test(m)) return "La contraseña tiene que tener al menos 6 caracteres";
  if (/rate limit/i.test(m)) return "Demasiados intentos seguidos: esperá unos minutos";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Sin conexión con el servidor: revisá internet e intentá de nuevo";
  if (code === "42501" || /row-level security/i.test(m)) return /^Tu rol/.test(m) ? m : "Tu rol no permite hacer este cambio";
  if (/Anonymous sign-ins are disabled/i.test(m)) return "El acceso por enlace todavía no está habilitado";
  return m;
}
