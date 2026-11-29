/**
 * Capa de persistencia. La app solo conoce la interfaz `DataRepository`.
 * Hoy: `LocalStorageRepository` (navegador). Mañana: un `SupabaseRepository`
 * que implemente los mismos métodos contra tablas reales, sin tocar la UI.
 */
import { SCHEMA_VERSION, STORAGE_KEY } from "../domain/constants.ts";
import type { Database } from "../domain/types.ts";
import { DEMO_ZONES, createSeedDatabase } from "./seed.ts";

export interface DataRepository {
  load(): Database;
  save(db: Database): void;
  reset(): Database;
  /** Suscripción a cambios externos (otra pestaña). Devuelve función para desuscribir. */
  subscribe(cb: (db: Database) => void): () => void;
}

export class StorageQuotaError extends Error {
  constructor() {
    super("El almacenamiento local del navegador está lleno. Eliminá adjuntos o fotos grandes, o restaurá los datos de demostración.");
  }
}

/**
 * Completa campos agregados en versiones posteriores sin perder los datos guardados
 * (p. ej. la cobranza: `payments`).
 */
export function normalize(db: Database): Database {
  db.payments ??= [];
  db.settings.delivery ??= { zones: DEMO_ZONES.map((z) => ({ ...z, cities: [...z.cities], days: [...z.days] })), cutoffHour: 18 };
  return db;
}

export class LocalStorageRepository implements DataRepository {
  private key: string;
  constructor(key = STORAGE_KEY) {
    this.key = key;
  }

  load(): Database {
    try {
      const raw = window.localStorage.getItem(this.key);
      if (raw) {
        const db = JSON.parse(raw) as Database;
        if (db.schemaVersion === SCHEMA_VERSION) return normalize(db);
        // Punto de migración entre versiones del esquema.
      }
    } catch {
      // Datos corruptos: se regeneran los datos de demostración.
    }
    const seed = createSeedDatabase();
    this.save(seed);
    return seed;
  }

  save(db: Database) {
    try {
      window.localStorage.setItem(this.key, JSON.stringify(db));
    } catch (e) {
      if (e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22)) throw new StorageQuotaError();
      throw e;
    }
  }

  reset(): Database {
    // También se vacían los carritos del portal guardados en este navegador.
    Object.keys(window.localStorage)
      .filter((k) => k.startsWith("dc-cart-"))
      .forEach((k) => window.localStorage.removeItem(k));
    const seed = createSeedDatabase();
    this.save(seed);
    return seed;
  }

  subscribe(cb: (db: Database) => void) {
    const handler = (e: StorageEvent) => {
      if (e.key !== this.key || !e.newValue) return;
      try {
        cb(normalize(JSON.parse(e.newValue) as Database));
      } catch {
        /* ignorar */
      }
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }

  usageBytes() {
    const raw = window.localStorage.getItem(this.key);
    return raw ? raw.length * 2 : 0;
  }
}
