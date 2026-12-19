import type { APIRoute } from 'astro';
import { enviarLembreteRetorno, painelAdesao } from '../../../lib/adesao-queries';
import {
  erroResposta, naoEncontrado, semAcesso, treinadorCrm,
} from '../../../lib/clientes-http';

// Fase C — painel de adesão do professor: GET lista alunos visíveis com
// status (em dia/atenção/sumiu); POST {acao:'lembrete', clienteId}
// envia o lembrete de retorno (push, trava anti-spam de 3 dias).
export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const dados = await painelAdesao(user);
  return dados ? Response.json(dados) : semAcesso();
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  if (body?.acao !== 'lembrete' || !body?.clienteId) {
    return Response.json(
      { error: 'acao=lembrete e clienteId são obrigatórios' }, { status: 400 });
  }
  try {
    const resultado = await enviarLembreteRetorno(user, body.clienteId);
    return resultado
      ? Response.json({ success: true, ...resultado })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
