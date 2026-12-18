import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import type { AstroCookies } from 'astro';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import type { Role } from './tenant';

// QA médios 18/12/2026: sem segredo fallback. JWT_SECRET precisa estar
// definido (mínimo 32 caracteres) em qualquer ambiente — produção, dev e
// teste usam env explícita. Sem ele, assinar/verificar falha fechado em
// vez de aceitar um segredo conhecido do código.
export function resolverSegredoJwt(
  env: Record<string, string | undefined> = process.env,
): string {
  const segredo = env.JWT_SECRET;
  if (!segredo || segredo.length < 32) {
    throw new Error(
      'JWT_SECRET ausente ou curto demais (mínimo 32 caracteres) — configure a variável de ambiente',
    );
  }
  return segredo;
}

const TOKEN_EXPIRATION = '7d';
const COOKIE_NAME = 'academia_token';

export interface AuthUser {
  id: string;
  email: string;
  nome: string;
  role: Role;
  academiaId: string;
}

export async function hashPassword(senha: string): Promise<string> {
  return bcrypt.hash(senha, 12);
}

export async function comparePassword(senha: string, hash: string): Promise<boolean> {
  return bcrypt.compare(senha, hash);
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { email: user.email, nome: user.nome, role: user.role, academiaId: user.academiaId },
    resolverSegredoJwt(),
    { subject: user.id, expiresIn: TOKEN_EXPIRATION },
  );
}

/** Só as claims do token (sem banco). Uso interno; rotas usam getAuthUser. */
export function verifyToken(token: string): AuthUser | null {
  try {
    const payload = jwt.verify(token, resolverSegredoJwt()) as jwt.JwtPayload & {
      email: string;
      nome: string;
      role: Role;
      academiaId?: string;
    };
    if (!payload.sub || !payload.email || !payload.academiaId) return null;
    return {
      id: payload.sub,
      email: payload.email,
      nome: payload.nome,
      role: payload.role,
      academiaId: payload.academiaId,
    };
  } catch (e) {
    // Segredo mal configurado é erro de operação: falha fechado (sobe),
    // não vira "não autenticado" silencioso.
    if (e instanceof Error && e.message.startsWith('JWT_SECRET')) throw e;
    return null;
  }
}

/**
 * Usuário autenticado REVALIDADO no banco a cada requisição (QA médios
 * 18/12/2026): o token só prova identidade (sub); existência, ativo,
 * role, e-mail, nome e academia valem os do banco. Usuário excluído/
 * desativado, academia desativada ou role rebaixado refletem na hora,
 * mesmo com token de 7 dias ainda válido. Sem cache.
 */
export async function getAuthUser(cookies: AstroCookies): Promise<AuthUser | null> {
  const token = cookies.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const claims = verifyToken(token);
  if (!claims) return null;

  const [row] = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      nome: schema.users.nome,
      role: schema.users.role,
      academiaId: schema.users.academiaId,
      ativo: schema.users.ativo,
      academiaAtiva: schema.academias.ativa,
    })
    .from(schema.users)
    .innerJoin(schema.academias, eq(schema.academias.id, schema.users.academiaId))
    .where(eq(schema.users.id, claims.id))
    .limit(1);

  if (!row || !row.ativo || !row.academiaAtiva) return null;
  return {
    id: row.id,
    email: row.email,
    nome: row.nome,
    role: row.role,
    academiaId: row.academiaId,
  };
}

export function setAuthCookie(cookies: AstroCookies, token: string): void {
  cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 7,
    path: '/',
  });
}

export function clearAuthCookie(cookies: AstroCookies): void {
  cookies.delete(COOKIE_NAME, { path: '/' });
}
