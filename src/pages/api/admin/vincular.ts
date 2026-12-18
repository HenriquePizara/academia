import type { APIRoute } from 'astro';
import { z } from 'zod';
import { getAuthUser } from '../../../lib/auth';
import { vincularAlunoAPersonal } from '../../../lib/queries';

// Fase 2 — Parte B: o admin da academia vincula um aluno a um personal
// do mesmo tenant (ou desvincula, com personalId null). O middleware já
// bloqueia /api/admin para não-admin (403); aqui a checagem é repetida
// por defesa em profundidade.

const VincularSchema = z.object({
  alunoId: z.string().uuid('Aluno inválido'),
  personalId: z.string().uuid('Personal inválido').nullable(),
});

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  if (user.role !== 'admin') {
    return Response.json({ error: 'Acesso restrito ao admin da academia' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Corpo JSON inválido' }, { status: 400 });
  }

  const parsed = VincularSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'Dados inválidos' },
      { status: 400 },
    );
  }

  try {
    const aluno = await vincularAlunoAPersonal({
      ...parsed.data,
      academiaId: user.academiaId,
    });
    return Response.json({ success: true, aluno });
  } catch (err: any) {
    const msg = err?.message || 'Erro ao vincular aluno';
    const status = msg.includes('não encontrado') ? 404 : 400;
    return Response.json({ error: msg }, { status });
  }
};
