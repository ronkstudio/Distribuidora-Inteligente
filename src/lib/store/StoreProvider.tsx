"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Database, Settings } from "../domain/types.ts";
import { LocalStorageRepository, type DataRepository } from "../data/repository.ts";
import { useToast } from "@/components/ui/Toast";
import { rowsFromDb, type Rows } from "../cloud/mapping.ts";
import { fetchChangedOrders, loadCompany, myCompanies, pushChanges, type Membership } from "../cloud/repository.ts";
import { cloudError, enterDemo, savedCompany, supabase, enterCloud } from "../cloud/supabase.ts";

/** Datos de la cuenta cuando el panel trabaja contra Supabase. */
export interface CloudInfo {
  companyId: string;
  companyName: string;
  role: Membership["role"];
  email: string;
  /** Cambios todavía no confirmados por el servidor. */
  pending: number;
  signOut: () => Promise<void>;
}

interface StoreCtx {
  db: Database;
  /**
   * Ejecuta una mutación sobre una copia de la base, la persiste y actualiza la UI.
   * Devuelve el resultado de `fn` (o `true` si `fn` no devuelve nada), y `undefined` si falló
   * (el error se muestra como aviso). Así `if (mutate(...))` siempre distingue éxito de error.
   * Con datos en la nube, la pantalla se actualiza al instante y el guardado sigue en segundo
   * plano; si el servidor lo rechaza, se avisa y se recargan los datos guardados.
   */
  mutate: <T>(fn: (draft: Database) => T, successMessage?: string) => MutateResult<T> | undefined;
  reset: () => void;
  /** Reemplaza todos los datos por un respaldo ya validado (ver parseBackup). */
  restore: (db: Database) => void;
  repo: DataRepository | null;
  /** Presente solo con datos en la nube. */
  cloud: CloudInfo | null;
}

export type MutateResult<T> = [T] extends [void] ? true : T;

const Ctx = createContext<StoreCtx | null>(null);

function Loading({ text = "Cargando datos…" }: { text?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-2 text-sm text-ink-3">
      <div className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
        {text}
      </div>
    </div>
  );
}

/* =============================== Demo (navegador) =============================== */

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

  const value = useMemo(() => (db && repoRef.current ? { db, mutate, reset, restore, repo: repoRef.current, cloud: null } : null), [db, mutate, reset, restore]);

  if (!value) return <Loading />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* =============================== Nube (Supabase) =============================== */

const REFRESH_MS = 30_000;

export function CloudStoreProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const [db, setDb] = useState<Database | null>(null);
  const [info, setInfo] = useState<Omit<CloudInfo, "pending" | "signOut"> | null>(null);
  const [pending, setPending] = useState(0);
  const [fatal, setFatal] = useState<string | null>(null);
  const dbRef = useRef<Database | null>(null);
  const snapshot = useRef<{ rows: Rows; settings: Settings } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef(0);
  const companyRef = useRef<string | null>(null);

  const setBoth = useCallback((next: Database) => {
    dbRef.current = next;
    setDb(next);
  }, []);

  const reload = useCallback(async () => {
    const cid = companyRef.current;
    if (!cid) return;
    const { db: fresh, rows } = await loadCompany(cid);
    snapshot.current = { rows, settings: structuredClone(fresh.settings) };
    setBoth(fresh);
  }, [setBoth]);

  // Sesión, distribuidora y carga inicial.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sb = supabase();
        const { data } = await sb.auth.getSession();
        const user = data.session?.user;
        if (!user || user.is_anonymous) {
          enterDemo();
          router.replace("/ingresar/");
          return;
        }
        const companies = await myCompanies();
        const chosen = companies.find((c) => c.companyId === savedCompany()) ?? companies[0];
        if (!chosen) {
          router.replace("/ingresar/");
          return;
        }
        enterCloud(chosen.companyId);
        companyRef.current = chosen.companyId;
        const { db: loaded, rows } = await loadCompany(chosen.companyId);
        if (cancelled) return;
        snapshot.current = { rows, settings: structuredClone(loaded.settings) };
        setInfo({ companyId: chosen.companyId, companyName: chosen.companyName, role: chosen.role, email: user.email ?? "" });
        setBoth(loaded);
      } catch (e) {
        if (!cancelled) setFatal(cloudError(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, setBoth]);

  /** Envía al servidor lo que cambió respecto de la última foto guardada. */
  const flush = useCallback(
    (draft: Database) => {
      pendingRef.current++;
      setPending(pendingRef.current);
      queue.current = queue.current.then(async () => {
        const cid = companyRef.current;
        const snap = snapshot.current;
        if (!cid || !snap) return;
        const next = rowsFromDb(draft, cid);
        try {
          const res = await pushChanges(cid, snap.rows, next, snap.settings, draft.settings);
          snapshot.current = { rows: next, settings: structuredClone(draft.settings) };
          if (res.renumbered.length || (res.nextOrderNumber && dbRef.current && res.nextOrderNumber > dbRef.current.settings.orders.nextOrderNumber)) {
            // Otra persona (o el portal) usó el número propuesto: se toma el que asignó la base.
            const patched = structuredClone(dbRef.current!);
            for (const r of res.renumbered) {
              const o = patched.orders.find((x) => x.id === r.id);
              if (o) o.number = r.number;
            }
            if (res.nextOrderNumber) patched.settings.orders.nextOrderNumber = Math.max(patched.settings.orders.nextOrderNumber, res.nextOrderNumber);
            snapshot.current = { rows: rowsFromDb(patched, cid), settings: structuredClone(patched.settings) };
            setBoth(patched);
            if (res.renumbered.length) toast.info("Se cargó otro pedido al mismo tiempo: el número de tu pedido se ajustó");
          }
        } catch (e) {
          toast.error(`No se pudo guardar el último cambio: ${cloudError(e)}. Se recargaron los datos guardados.`);
          try {
            await reload();
          } catch {
            /* sin conexión: queda la versión en pantalla */
          }
        } finally {
          pendingRef.current--;
          setPending(pendingRef.current);
        }
      });
    },
    [reload, setBoth, toast],
  );

  const mutate = useCallback(
    <T,>(fn: (draft: Database) => T, successMessage?: string): MutateResult<T> | undefined => {
      const current = dbRef.current;
      if (!current) return undefined;
      const draft = structuredClone(current);
      try {
        const result = fn(draft);
        setBoth(draft);
        flush(draft);
        if (successMessage) toast.success(successMessage);
        return (result === undefined ? true : result) as MutateResult<T>;
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Ocurrió un error inesperado");
        return undefined;
      }
    },
    [flush, setBoth, toast],
  );

  // Pedidos nuevos o cambiados desde el portal: se traen cada 30 s y al volver a la pestaña.
  useEffect(() => {
    if (!info) return;
    let busy = false;
    const refresh = async () => {
      if (busy || pendingRef.current > 0 || document.visibilityState !== "visible" || !dbRef.current) return;
      busy = true;
      try {
        const { orders, nextOrderNumber } = await fetchChangedOrders(info.companyId, dbRef.current);
        const cur = dbRef.current;
        if (pendingRef.current > 0 || !cur) return;
        const needsNumber = nextOrderNumber !== undefined && nextOrderNumber > cur.settings.orders.nextOrderNumber;
        if (!orders.length && !needsNumber) return;
        const next = structuredClone(cur);
        for (const o of orders) {
          const i = next.orders.findIndex((x) => x.id === o.id);
          if (i >= 0) next.orders[i] = o;
          else next.orders.unshift(o);
        }
        next.orders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.number - a.number));
        if (needsNumber) next.settings.orders.nextOrderNumber = nextOrderNumber!;
        snapshot.current = { rows: rowsFromDb(next, info.companyId), settings: structuredClone(next.settings) };
        setBoth(next);
      } catch {
        /* se reintenta en el próximo ciclo */
      } finally {
        busy = false;
      }
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, [info, setBoth]);

  // No cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingRef.current > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const signOut = useCallback(async () => {
    await queue.current;
    await supabase().auth.signOut();
    enterDemo();
    window.location.replace(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/ingresar/`);
  }, []);

  const unavailable = useCallback(() => toast.error("No disponible con datos en la nube"), [toast]);

  const value = useMemo(
    () => (db && info ? { db, mutate, reset: unavailable, restore: unavailable, repo: null, cloud: { ...info, pending, signOut } } : null),
    [db, info, mutate, unavailable, pending, signOut],
  );

  if (fatal) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-surface-2 p-6 text-center">
        <p className="text-base font-semibold">No se pudieron cargar los datos</p>
        <p className="max-w-md text-sm text-ink-3">{fatal}</p>
        <button onClick={() => window.location.reload()} className="mt-2 h-9 rounded-lg bg-accent px-4 text-sm font-medium text-white">
          Reintentar
        </button>
      </div>
    );
  }
  if (!value) return <Loading text="Cargando tu distribuidora…" />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/* ============== Datos fijos (portal del comercio con datos en la nube) ============== */

/** Expone una base de solo lectura (armada desde el servidor) a componentes que usan useDb(). */
export function StaticStore({ db, children }: { db: Database; children: React.ReactNode }) {
  const toast = useToast();
  const value = useMemo<StoreCtx>(
    () => ({
      db,
      mutate: () => {
        toast.error("Acción no disponible");
        return undefined;
      },
      reset: () => {},
      restore: () => {},
      repo: null,
      cloud: null,
    }),
    [db, toast],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore fuera de StoreProvider");
  return v;
}

export const useDb = () => useStore().db;
export const useCloud = () => useStore().cloud;
