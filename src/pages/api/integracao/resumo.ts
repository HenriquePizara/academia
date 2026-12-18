import type { APIRoute } from 'astro';
import {
  autenticarChaveApi, resumoIntegracao,
} from '../../../lib/plataforma-queries';

// Fase 7 integração de leitura: GET /api/integracao/resumo com
// Authorization: Bearer wb_live_... (chave do tenant, escopo leitura).
// Sem sessão: o middleware libera o prefixo e a autenticação é a
// chave (hash no banco, revogável). Resposta sem e-mail/telefone.
export const GET: APIRoute = async ({ request }) => {
  const auth = request.headers.get('authorization') ?? '';
  const chave = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  const sessao = await autenticarChaveApi(chave);
  if (!sessao) {
    return Response.json({ error: 'Chave de API inválida ou revogada' }, { status: 401 });
  }
  const resumo = await resumoIntegracao(sessao.academiaId);
  return resumo
    ? Response.json(resumo)
    : Response.json({ error: 'Academia não encontrada' }, { status: 404 });
};
