// Fase 5 comunicação — regras puras (tipos, template, validação), sem
// banco. Queries em comunicacao-queries.ts.
//
// REGRA DURA do Henrique: WhatsApp só manual. Template aqui só vira
// texto + link wa.me para o humano CLICAR; nenhum envio automático.
import { buildWhatsAppLinkParaAluno } from './telefone';
import { parseData, parseHorario, textoLimpo } from './prescricao';

export const COMUNICACAO_TIPOS = [
  'evento', 'confirmar_presenca', 'mensagem', 'marcar_lidas',
  'post', 'curtida', 'comentario', 'template', 'render_template',
  'notificacao_lida',
] as const;
export type ComunicacaoTipo = (typeof COMUNICACAO_TIPOS)[number];
export const isComunicacaoTipo = (v: unknown): v is ComunicacaoTipo =>
  typeof v === 'string' && (COMUNICACAO_TIPOS as readonly string[]).includes(v);

export const PRESENCA_STATUS = ['PENDENTE', 'CONFIRMADO', 'RECUSADO'] as const;
export type PresencaStatus = (typeof PRESENCA_STATUS)[number];
export const isPresencaStatus = (v: unknown): v is PresencaStatus =>
  typeof v === 'string' && (PRESENCA_STATUS as readonly string[]).includes(v);

export const PRESENCA_LABEL: Record<PresencaStatus, string> = {
  PENDENTE: 'Aguardando confirmação',
  CONFIRMADO: 'Presença confirmada',
  RECUSADO: 'Não vai',
};

export const NOTIFICACAO_LABEL: Record<string, string> = {
  MENSAGEM: 'Mensagem',
  AGENDA: 'Agenda',
  FEED_POST: 'Feed',
  FEED_COMENTARIO: 'Comentário',
  PRESENCA: 'Presença',
};

/** Variáveis suportadas no template: {{nome}}, {{primeiro_nome}}, {{academia}}, {{personal}}. */
export const TEMPLATE_VARIAVEIS = ['nome', 'primeiro_nome', 'academia', 'personal'] as const;

export function variaveisDoTemplate(texto: string): string[] {
  const achadas = new Set<string>();
  for (const m of String(texto ?? '').matchAll(/\{\{\s*([a-z_]+)\s*\}\}/gi)) {
    achadas.add(m[1].toLowerCase());
  }
  return [...achadas];
}

export interface TemplateVars {
  nome?: string | null;
  academia?: string | null;
  personal?: string | null;
}

/** Substitui as variáveis conhecidas; desconhecida/sem valor fica como está. */
export function renderizarTemplate(texto: string, vars: TemplateVars): string {
  const nome = (vars.nome ?? '').trim();
  const valores: Record<string, string> = {
    nome,
    primeiro_nome: nome.split(/\s+/)[0] ?? '',
    academia: (vars.academia ?? '').trim(),
    personal: (vars.personal ?? '').trim(),
  };
  return String(texto ?? '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (original, chave) => {
    const valor = valores[String(chave).toLowerCase()];
    return valor ? valor : original;
  });
}

/**
 * Link wa.me MANUAL do template renderizado para o telefone do cliente,
 * ou null sem telefone válido. Quem envia é o humano que clica.
 */
export function linkWhatsAppTemplate(
  telefone: string | null | undefined,
  textoRenderizado: string,
): string | null {
  const texto = textoLimpo(textoRenderizado, 2000);
  if (!texto) return null;
  return buildWhatsAppLinkParaAluno(telefone, texto);
}

/** Evento válido: título, data ISO e horários coerentes (fim depois do início). */
export function validarEvento(dados: Record<string, unknown>) {
  const titulo = textoLimpo(dados.titulo, 160);
  const data = parseData(dados.data);
  const horaInicio = dados.horaInicio ? parseHorario(dados.horaInicio) : null;
  const horaFim = dados.horaFim ? parseHorario(dados.horaFim) : null;
  if (!titulo) return { ok: false as const, erro: 'Título do evento é obrigatório' };
  if (!data) return { ok: false as const, erro: 'Data do evento inválida' };
  if (dados.horaInicio && !horaInicio) return { ok: false as const, erro: 'Hora de início inválida' };
  if (dados.horaFim && !horaFim) return { ok: false as const, erro: 'Hora de fim inválida' };
  if (horaInicio && horaFim && horaFim <= horaInicio) {
    return { ok: false as const, erro: 'Hora de fim precisa ser depois da hora de início' };
  }
  return {
    ok: true as const,
    dados: {
      titulo,
      descricao: textoLimpo(dados.descricao, 2000),
      data,
      horaInicio,
      horaFim,
      local: textoLimpo(dados.local, 160),
    },
  };
}

/** Texto de mensagem/post/comentário: obrigatório, com teto. */
export function textoMensagem(v: unknown, max = 2000): string | null {
  return textoLimpo(v, max);
}

/** Resumo de não lidas para o cabeçalho da tela. */
export function totalNaoLidas(mensagens: number, notificacoes: number): number {
  const m = Number.isFinite(mensagens) ? Math.max(0, Math.trunc(mensagens)) : 0;
  const n = Number.isFinite(notificacoes) ? Math.max(0, Math.trunc(notificacoes)) : 0;
  return m + n;
}
