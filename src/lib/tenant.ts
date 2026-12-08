import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';

// Fundação multi-tenant (Fase 1).
//
// Regras decididas no Grill-Me (08/12/2026):
// - Cada academia é um tenant; nenhum dado de negócio circula sem academiaId.
// - Papéis: aluno, personal e admin. O admin vê só a própria academia
//   (nunca outras academias); o personal vê só os próprios alunos — e os
//   alunos ainda sem personal vinculado (regra pré-existente, preservada,
//   agora restrita ao tenant).
// - A academia padrão é a que já existe em produção (dados atuais). O id é
//   fixo e determinístico para que seed e migration 0002 façam o backfill
//   para o mesmo tenant sem apagar nada.

export const DEFAULT_ACADEMIA_ID = '00000000-0000-0000-0000-000000000001';
export const DEFAULT_ACADEMIA_SLUG = 'academia';
export const DEFAULT_ACADEMIA_NOME = 'Academia';

export type Role = 'admin' | 'personal' | 'aluno';

export interface TenantUser {
  id: string;
  email: string;
  nome: string;
  role: Role;
  academiaId: string;
}

export function isAdmin(user: Pick<TenantUser, 'role'>): boolean {
  return user.role === 'admin';
}

export function isPersonal(user: Pick<TenantUser, 'role'>): boolean {
  return user.role === 'personal';
}

export function isTreinador(user: Pick<TenantUser, 'role'>): boolean {
  return user.role === 'personal' || user.role === 'admin';
}

/** Verdadeiro só quando o registro pertence ao tenant do usuário. */
export function pertenceAoTenant(
  user: Pick<TenantUser, 'academiaId'>,
  academiaId: string | null | undefined,
): boolean {
  return Boolean(academiaId) && academiaId === user.academiaId;
}

/**
 * Garante que a academia padrão existe (upsert por slug) e devolve o id.
 * Usado pelo seed e pelo registro público, para que um usuário novo nunca
 * fique sem tenant. Não apaga nem altera academias existentes.
 */
export async function ensureAcademiaPadrao(): Promise<string> {
  const [row] = await db
    .insert(schema.academias)
    .values({
      id: DEFAULT_ACADEMIA_ID,
      nome: DEFAULT_ACADEMIA_NOME,
      slug: DEFAULT_ACADEMIA_SLUG,
    })
    .onConflictDoNothing()
    .returning({ id: schema.academias.id });
  if (row) return row.id;
  return DEFAULT_ACADEMIA_ID;
}

/** Devolve a academia do usuário ou null quando o id não existe mais. */
export async function getAcademiaDoUsuario(user: Pick<TenantUser, 'academiaId'>) {
  const [academia] = await db
    .select()
    .from(schema.academias)
    .where(eq(schema.academias.id, user.academiaId))
    .limit(1);
  return academia ?? null;
}
