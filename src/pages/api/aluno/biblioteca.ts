import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import {
  atualizarProgresso, getBiblioteca,
} from '../../../lib/bibliotecas-queries';
import { erroResposta } from '../../../lib/clientes-http';

// Fase 4 — visão do aluno: técnicas ativas, cursos publicados e os
// grupos/desafios de que participa. Aluno não cria nada na biblioteca;
// só atualiza o próprio progresso num desafio.
async function aluno(cookies: Parameters<typeof getAuthUser>[0]) {
  const user = await getAuthUser(cookies);
  return user && user.role === 'aluno' ? user : null;
}

const semAcesso = () =>
  Response.json({ error: 'Acesso restrito a alunos' }, { status: 403 });

export const GET: APIRoute = async ({ cookies }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  return Response.json(await getBiblioteca(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await aluno(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const dados = body?.dados ?? body ?? {};
  if (body?.tipo !== 'progresso' || !dados.participanteId) {
    return Response.json(
      { error: 'Aluno só atualiza o próprio progresso (tipo=progresso)' },
      { status: 400 },
    );
  }
  try {
    const registro = await atualizarProgresso(user, dados.participanteId, dados.progresso);
    return registro
      ? Response.json({ success: true, registro })
      : Response.json({ error: 'Participação não encontrada' }, { status: 404 });
  } catch (e) { return erroResposta(e); }
};
