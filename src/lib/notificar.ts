// Notificação in-app + Web Push (extraído de comunicacao-queries na
// Fase C para prescrição/adesão reusarem sem import circular).
// O push é espelho da notificação in-app: falha do provedor nunca
// derruba o fluxo principal.
import { db, schema } from '../db/client';
import { enviarPushParaUsuario } from './push-queries';

export type NotificacaoTipo =
  | 'MENSAGEM' | 'AGENDA' | 'FEED_POST' | 'FEED_COMENTARIO' | 'PRESENCA'
  | 'ADESAO' | 'CAPTACAO' | 'RETENCAO' | 'LOJA' | 'CONTEUDO';

export async function notificar(
  academiaId: string,
  userId: string | null | undefined,
  tipo: NotificacaoTipo,
  titulo: string,
  texto: string | null,
  link: string,
  referenciaId?: string | null,
) {
  if (!userId) return;
  await db.insert(schema.notificacoes).values({
    academiaId, userId, tipo, titulo: titulo.slice(0, 160),
    texto: texto?.slice(0, 500) ?? null, link, referenciaId: referenciaId ?? null,
  });
  try {
    await enviarPushParaUsuario(academiaId, userId, titulo, texto, link, tipo);
  } catch { /* provedor fora do ar: in-app já gravada */ }
}
