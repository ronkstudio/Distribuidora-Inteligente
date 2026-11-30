"use client";

import { Check, Copy, MessageSquare, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ROLES, ROLE_HINT, ROLE_LABEL, type Role } from "@/lib/cloud/roles";
import { absoluteUrl, cloudError, supabase } from "@/lib/cloud/supabase";
import { useCloud } from "@/lib/store/StoreProvider";
import { copyText } from "@/lib/utils/clipboard";
import { fmtShort } from "@/lib/utils/format";
import { CopyFallbackModal } from "./CopyFallbackModal";
import { useConfirm } from "./ui/Modal";
import { useToast } from "./ui/Toast";
import { Badge, Button, Card, CardHeader, Field, Input, Select } from "./ui/primitives";

interface Member {
  user_id: string;
  email: string;
  role: Role;
  created_at: string;
  soy_yo: boolean;
}

interface Invitation {
  id: string;
  email: string;
  role: Role;
  token: string;
  created_at: string;
  expires_at: string;
}

export const inviteUrl = (token: string) => absoluteUrl(`/ingresar/?invitacion=${token}`);

/**
 * Equipo de la distribuidora. El dueño invita con un enlace (no se mandan emails),
 * cambia roles y saca personas. El resto del equipo ve quiénes son.
 */
export function TeamCard() {
  const cloud = useCloud()!;
  const toast = useToast();
  const confirm = useConfirm();
  const owner = cloud.role === "dueno";
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("administracion");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [manual, setManual] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const { data, error } = await sb.rpc("equipo", { p_company: cloud.companyId });
    if (error) throw error;
    setMembers(data as Member[]);
    if (owner) {
      const inv = await sb
        .from("invitations")
        .select("id, email, role, token, created_at, expires_at")
        .eq("company_id", cloud.companyId)
        .is("accepted_at", null)
        .order("created_at", { ascending: false });
      if (inv.error) throw inv.error;
      setInvites((inv.data as Invitation[]).filter((i) => new Date(i.expires_at) > new Date()));
    }
  }, [cloud.companyId, owner]);

  useEffect(() => {
    load().catch((e) => toast.error(cloudError(e)));
  }, [load, toast]);

  const copy = async (inv: Pick<Invitation, "token" | "role" | "id">, kind: "link" | "msg") => {
    const url = inviteUrl(inv.token);
    const text =
      kind === "link"
        ? url
        : `Te sumé al equipo de ${cloud.companyName} en Distribuidora Inteligente, como ${ROLE_LABEL[inv.role]}. Entrá con este enlace y creá tu cuenta con este mismo email: ${url}`;
    if (await copyText(text)) {
      setCopied(`${inv.id}-${kind}`);
      toast.success(kind === "link" ? "Enlace copiado" : "Mensaje copiado");
      setTimeout(() => setCopied(null), 2500);
    } else setManual(text);
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const m = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) {
      setError("Escribí un email válido");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { data, error } = await supabase().rpc("invitar_miembro", { p_company: cloud.companyId, p_email: m, p_role: role });
      if (error) throw error;
      setEmail("");
      await load();
      await copy({ token: data as string, role, id: "nueva" }, "msg");
    } catch (err) {
      setError(cloudError(err));
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (m: Member, next: Role) => {
    const { error } = await supabase().from("company_members").update({ role: next }).eq("company_id", cloud.companyId).eq("user_id", m.user_id);
    if (error) toast.error(cloudError(error));
    else toast.success(`${m.email} ahora es ${ROLE_LABEL[next]}`);
    await load().catch(() => {});
  };

  const remove = async (m: Member) => {
    const ok = await confirm({
      title: `¿Sacar a ${m.email} del equipo?`,
      message: "Deja de ver los datos de la distribuidora apenas recargue la página. Lo que cargó queda guardado.",
      confirmLabel: "Sacar del equipo",
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase().from("company_members").delete().eq("company_id", cloud.companyId).eq("user_id", m.user_id);
    if (error) toast.error(cloudError(error));
    else toast.success("Listo");
    await load().catch(() => {});
  };

  const cancelInvite = async (i: Invitation) => {
    const { error } = await supabase().from("invitations").delete().eq("id", i.id);
    if (error) toast.error(cloudError(error));
    await load().catch(() => {});
  };

  return (
    <Card padded={false} className="xl:col-span-2">
      <CardHeader
        title="Equipo"
        subtitle={owner ? "Cada persona entra con su email y ve lo que corresponde a su rol." : "Las personas de la distribuidora. Las suma y les cambia el rol el dueño."}
      />
      <div className="divide-y divide-line-2">
        {members === null ? (
          <p className="px-5 py-4 text-sm text-ink-3">Cargando…</p>
        ) : (
          members.map((m) => (
            <div key={m.user_id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent uppercase">{m.email.slice(0, 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {m.email} {m.soy_yo && <span className="font-normal text-ink-3">(vos)</span>}
                </span>
                <span className="block text-[12px] text-ink-3">Desde el {fmtShort(m.created_at)}</span>
              </span>
              {owner && !m.soy_yo ? (
                <>
                  <Select value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)} className="w-auto" aria-label={`Rol de ${m.email}`}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </Select>
                  <button onClick={() => remove(m)} className="rounded-md p-1.5 text-ink-4 hover:bg-bad-soft hover:text-bad" title="Sacar del equipo" aria-label={`Sacar a ${m.email}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <Badge tone={m.role === "dueno" ? "blue" : "neutral"}>{ROLE_LABEL[m.role]}</Badge>
              )}
            </div>
          ))
        )}
      </div>

      {owner && (
        <div className="border-t border-line p-5">
          {invites.length > 0 && (
            <div className="mb-5">
              <p className="mb-2 text-[13px] font-medium text-ink-2">Invitaciones sin usar</p>
              <ul className="divide-y divide-line-2 rounded-lg border border-line">
                {invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      {i.email} · <span className="text-ink-3">{ROLE_LABEL[i.role]} · vence el {fmtShort(i.expires_at)}</span>
                    </span>
                    <Button size="sm" variant="ghost" icon={copied === `${i.id}-msg` ? <Check className="h-4 w-4 text-ok" /> : <MessageSquare className="h-4 w-4" />} onClick={() => copy(i, "msg")}>
                      Mensaje
                    </Button>
                    <Button size="sm" variant="ghost" icon={copied === `${i.id}-link` ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />} onClick={() => copy(i, "link")}>
                      Enlace
                    </Button>
                    <button onClick={() => cancelInvite(i)} className="rounded-md p-1.5 text-ink-4 hover:bg-surface-3 hover:text-ink-2" title="Cancelar invitación" aria-label="Cancelar invitación">
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form onSubmit={invite} className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end" noValidate>
            <Field label="Invitar por email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@ejemplo.com" />
            </Field>
            <Field label="Rol" hint={ROLE_HINT[role]}>
              <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="primary" icon={<UserPlus className="h-4 w-4" />} disabled={busy} className="sm:mb-5">
              {busy ? "Creando…" : "Crear invitación"}
            </Button>
          </form>
          {error && <p className="mt-2 rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
          <p className="mt-2 text-[12px] text-ink-3">Se copia un mensaje con el enlace para que se lo mandes por WhatsApp o email. Vence en 7 días y sirve solo para ese email.</p>
        </div>
      )}
      {manual !== null && <CopyFallbackModal text={manual} onClose={() => setManual(null)} />}
    </Card>
  );
}
