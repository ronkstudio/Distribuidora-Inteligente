/**
 * Roles del equipo. Lo que cada rol puede modificar lo controla la base de datos
 * (supabase/migrations/20261201000000_equipo_y_permisos.sql); acá solo se decide qué
 * secciones se muestran, para que cada persona vea lo de su tarea.
 */
export type Role = "dueno" | "administracion" | "deposito" | "chofer";

export const ROLES: Role[] = ["dueno", "administracion", "deposito", "chofer"];

export const ROLE_LABEL: Record<Role, string> = { dueno: "Dueño", administracion: "Administración", deposito: "Depósito", chofer: "Chofer" };

export const ROLE_HINT: Record<Role, string> = {
  dueno: "Todo, incluido el equipo",
  administracion: "Todo menos el equipo",
  deposito: "Prepara pedidos y mueve stock",
  chofer: "Entrega pedidos y registra cobros",
};

/** Secciones del panel que ve cada rol (prefijos de ruta). */
const SECTIONS: Record<Role, string[] | "todas"> = {
  dueno: "todas",
  administracion: "todas",
  deposito: ["/admin", "/admin/pedidos", "/admin/inventario", "/admin/productos"],
  chofer: ["/admin", "/admin/pedidos", "/admin/clientes", "/admin/cobranzas"],
};

/** ¿El rol ve esta sección? `exact` para el inicio del panel. */
export function canSee(role: Role | null | undefined, href: string): boolean {
  if (!role) return true; // demo
  const s = SECTIONS[role];
  if (s === "todas") return true;
  const path = href.replace(/\/$/, "").split("?")[0] || "/admin";
  return s.some((p) => (p === "/admin" ? path === "/admin" : path === p || path.startsWith(`${p}/`)));
}

export const isAdminRole = (role: Role | null | undefined) => !role || role === "dueno" || role === "administracion";
