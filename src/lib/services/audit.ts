import type { AuditEntity, Database } from "../domain/types.ts";
import { nowISO, uid } from "../utils/id.ts";

/** Registra un evento en el historial general. Todos los servicios que mutan datos lo usan. */
export function logAudit(db: Database, entity: AuditEntity, action: string, description: string, refId?: string, at = nowISO()) {
  db.audit.unshift({ id: uid("aud"), at, entity, action, description, refId });
  // Límite defensivo para no agotar el almacenamiento local.
  if (db.audit.length > 3000) db.audit.length = 3000;
}
