"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Database } from "../domain/types.ts";
import { LocalStorageRepository, type DataRepository } from "../data/repository.ts";
import { useToast } from "@/components/ui/Toast";

interface StoreCtx {
  db: Database;
  /**
   * Ejecuta una mutación sobre una copia de la base, la persiste y actualiza la UI.
   * Devuelve el resultado de `fn` (o `true` si `fn` no devuelve nada), y `undefined` si falló
   * (el error se muestra como aviso). Así `if (mutate(...))` siempre distingue éxito de error.
   */
  mutate: <T>(fn: (draft: Database) => T, successMessage?: string) => MutateResult<T> | undefined;
  reset: () => void;
  /** Reemplaza todos los datos por un respaldo ya validado (ver parseBackup). */
  restore: (db: Database) => void;
  repo: DataRepository;
}

export type MutateResult<T> = [T] extends [void] ? true : T;

const Ctx = createContext<StoreCtx | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const repoRef = useRef<LocalStorageRepository | null>(null);
  const [db, setDb] = useState<Database | null>(null);
  const dbRef = useRef<Database | null>(null);
  const toast = useToast();

  useEffect(() => {
    const repo = new LocalStorageRepository();
    repoRef.current = repo;
    const loaded = repo.load();
    dbRef.current = loaded;
    setDb(loaded);
    // Sincroniza admin ↔ portal abiertos en distintas pestañas.
    return repo.subscribe((next) => {
      dbRef.current = next;
      setDb(next);
    });
  }, []);

  const mutate = useCallback(
    <T,>(fn: (draft: Database) => T, successMessage?: string): MutateResult<T> | undefined => {
      const repo = repoRef.current;
      const current = dbRef.current;
      if (!repo || !current) return undefined;
      const draft = structuredClone(current);
      try {
        const result = fn(draft);
        repo.save(draft);
        dbRef.current = draft;
        setDb(draft);
        if (successMessage) toast.success(successMessage);
        return (result === undefined ? true : result) as MutateResult<T>;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Ocurrió un error inesperado");
        return undefined;
      }
    },
    [toast],
  );

  const reset = useCallback(() => {
    const repo = repoRef.current;
    if (!repo) return;
    const fresh = repo.reset();
    dbRef.current = fresh;
    setDb(fresh);
    toast.success("Datos de demostración restaurados");
  }, [toast]);

  const restore = useCallback(
    (next: Database) => {
      const repo = repoRef.current;
      if (!repo) return;
      try {
        repo.save(next);
        dbRef.current = next;
        setDb(next);
        toast.success("Respaldo restaurado");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo restaurar el respaldo");
      }
    },
    [toast],
  );

  const value = useMemo(() => (db && repoRef.current ? { db, mutate, reset, restore, repo: repoRef.current } : null), [db, mutate, reset, restore]);

  if (!value) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-2 text-sm text-ink-3">
        <div className="flex items-center gap-3">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
          Cargando datos…
        </div>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore fuera de StoreProvider");
  return v;
}

export const useDb = () => useStore().db;
