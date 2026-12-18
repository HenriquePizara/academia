import type { APIRoute } from 'astro';
import { getAuthUser } from '../../../lib/auth';
import {
  ErroPlataforma, getNpsAluno, responderNps,
} from '../../../lib/plataforma-queries';

// Fase 7 NPS do aluno: GET pesquisas vigentes + minha resposta;
// POST responde/atualiza a própria resposta (0–10 + comentário).
// Aluno não vê relatórios nem respostas de outros.
export const GET: APIRoute = async ({ cookies }) => {
  const user = await getAuthUser(cookies);
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  if (user.role !== 'aluno') {
    return Response.json({ error: 'Área do aluno' }, { status: 403 });
  }
  return Response.json(await getNpsAluno(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await getAuthUser(cookies);
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: 'Corpo inválido' }, { status: 400 });
  try {
    const registro = await responderNps(user, body.dados ?? body);
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : Response.json({ error: 'Pesquisa não encontrada nesta academia' }, { status: 404 });
  } catch (e) {
    if (e instanceof ErroPlataforma) {
      return Response.json({ error: e.message }, { status: e.status });
    }
    return Response.json(
      { error: e instanceof Error ? e.message : 'Erro inesperado' }, { status: 400 },
    );
  }
};
