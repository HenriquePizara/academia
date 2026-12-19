import type { APIRoute } from 'astro';
import {
  converterLead, converterPreAvaliacao, descartarCaptacao,
  enviarPushRetencao, estatisticasCaptacao, painelCaptacao,
  painelRetencao, salvarModeloRetencao,
} from '../../../lib/captacao-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';

// Fase D — painel de captação e retenção do treinador.
// GET: pré-avaliações, leads, régua (aniversário/sumido/inadimplente
// com wa.me MANUAL) e estatísticas. POST por ação: converter/descartar
// captação, push interno da régua, salvar modelo editável.
// Nenhuma ação dispara WhatsApp — link é para o humano clicar.
export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const [captacao, retencao, estatisticas] = await Promise.all([
    painelCaptacao(user), painelRetencao(user), estatisticasCaptacao(user),
  ]);
  return Response.json({ captacao, retencao, estatisticas });
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  try {
    switch (acao) {
      case 'converter_pre': {
        const r = await converterPreAvaliacao(user, String(body.id ?? ''));
        return r ? Response.json({ success: true, ...r })
          : Response.json({ error: 'Pré-avaliação não encontrada nesta academia' }, { status: 404 });
      }
      case 'converter_lead': {
        const r = await converterLead(user, String(body.id ?? ''));
        return r ? Response.json({ success: true, ...r })
          : Response.json({ error: 'Lead não encontrado nesta academia' }, { status: 404 });
      }
      case 'descartar_pre':
      case 'descartar_lead': {
        const ok = await descartarCaptacao(
          user, acao === 'descartar_pre' ? 'pre' : 'lead', String(body.id ?? ''));
        return ok ? Response.json({ success: true })
          : Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });
      }
      case 'push_retencao': {
        const r = await enviarPushRetencao(user, String(body.clienteId ?? ''), body.tipo);
        return r ? Response.json({ success: true, ...r })
          : Response.json({ error: 'Cliente não encontrado nesta academia' }, { status: 404 });
      }
      case 'salvar_modelo': {
        const r = await salvarModeloRetencao(user, body.tipo, body.texto);
        return Response.json({ success: true, ...r });
      }
      default:
        return Response.json({ error: 'Ação inválida' }, { status: 400 });
    }
  } catch (e) { return erroResposta(e); }
};
