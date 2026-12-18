import type { APIRoute } from 'astro';
import { isRegistroTipo } from '../../../../../lib/prescricao';
import {
  criarRegistro, excluirRegistro, getPrescricao,
} from '../../../../../lib/prescricao-queries';
import {
  erroResposta, naoEncontrado, semAcesso, treinadorCrm,
} from '../../../../../lib/clientes-http';

// Fase 3 prescrição do cliente: GET devolve tudo (dieta, cardio, avaliações,
// arquivos, feedbacks, diário, notas); POST cria um registro por `tipo`;
// DELETE ?tipo=&registroId= exclui.
export const GET: APIRoute = async ({ cookies, params }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const dados = await getPrescricao(user, params.id!);
  return dados ? Response.json(dados) : naoEncontrado();
};

export const POST: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  if (!body || !isRegistroTipo(body.tipo)) {
    return Response.json({ error: 'Tipo de registro inválido' }, { status: 400 });
  }
  try {
    const registro = await criarRegistro(user, params.id!, body.tipo, body.dados ?? body);
    return registro
      ? Response.json({ success: true, registro }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, params, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!isRegistroTipo(tipo) || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirRegistro(user, params.id!, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
