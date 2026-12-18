import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getAuthUser } from '../../../lib/auth';
import {
  atualizarUsuarioNoTenant,
  criarUsuarioNoTenant,
} from '../../../lib/queries';

// Fase 2 — Parte B: o admin da academia cria e gerencia personals e
// alunos do próprio tenant. O middleware já bloqueia /api/admin para
// não-admin (403); aqui a checagem é repetida por defesa em profundidade.
// Admin NÃO se cria por aqui: outro admin só nasce pela WBMonster
// (criação manual de academia/usuário), nunca por auto-cadastro.

const CriarUsuarioSchema = z.object({
  nome: z.string().min(2, 'Nome deve ter pelo menos 2 caracteres').max(255),
  email: z.string().email('E-mail inválido'),
  senha: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres').max(128),
  role: z.enum(['personal', 'aluno']),
  cref: z.string().max(32).optional(),
  telefone: z.string().max(32).optional(),
});

const AtualizarUsuarioSchema = z.object({
  id: z.string().uuid('Usuário inválido'),
  nome: z.string().min(2, 'Nome deve ter pelo menos 2 caracteres').max(255).optional(),
  cref: z.string().max(32).nullable().optional(),
  telefone: z.string().max(32).nullable().optional(),
  ativo: z.boolean().optional(),
  senha: z.string().min(6, 'Senha deve ter pelo menos 6 caracteres').max(128).optional(),
});

function erroAdmin(user: Awaited<ReturnType<typeof getAuthUser>>): string | null {
  if (!user) return 'Não autenticado';
  if (user.role !== 'admin') return 'Acesso restrito ao admin da academia';
  return null;
}

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  const erro = erroAdmin(user);
  if (erro) return Response.json({ error: erro }, { status: user ? 403 : 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corpo JSON inválido' }, { status: 400 });
  }

  const parsed = CriarUsuarioSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' },
      { status: 400 },
    );
  }

  try {
    const criado = await criarUsuarioNoTenant({
      ...parsed.data,
      academiaId: user!.academiaId,
    });
    return Response.json({ success: true, usuario: criado }, { status: 201 });
  } catch (err: any) {
    const msg = err?.message || 'Erro ao criar usuário';
    const status = msg.includes('já cadastrado') ? 409 : 400;
    return Response.json({ error: msg }, { status });
  }
};

export const PATCH: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  const erro = erroAdmin(user);
  if (erro) return Response.json({ error: erro }, { status: user ? 403 : 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corpo JSON inválido' }, { status: 400 });
  }

  const parsed = AtualizarUsuarioSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' },
      { status: 400 },
    );
  }

  try {
    const atualizado = await atualizarUsuarioNoTenant({
      ...parsed.data,
      academiaId: user!.academiaId,
      atorId: user!.id,
    });
    return Response.json({ success: true, usuario: atualizado });
  } catch (err: any) {
    const msg = err?.message || 'Erro ao atualizar usuário';
    const status = msg.includes('não encontrado') ? 404 : 400;
    return Response.json({ error: msg }, { status });
  }
};
