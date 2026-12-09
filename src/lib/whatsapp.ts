// Fase 2 — Parte B: WhatsApp da academia — SÓ desenho, sem disparo.
//
// Preferência registrada do Henrique: WhatsApp só manual, nada automático
// (nem para leads, nem para alunos). Por isso este módulo NÃO tem fetch,
// NÃO tem envio e NÃO importa nenhum cliente de WhatsApp: ele só monta
// o texto da mensagem e o link wa.me no número confirmado da academia,
// para o admin ou o personal CLICAR e enviar manualmente.
//
// Número confirmado pelo Henrique em 08/12/2026: (11) 97672-9229.
// O site inteiro já usa só esse número (unificado na Fase 2, Parte A).

export { buildWhatsAppLinkParaAluno } from './telefone';

export const WHATSAPP_NUMERO = '5511976729229';
export const WHATSAPP_DISPLAY = '(11) 97672-9229';

/** Link wa.me com a mensagem pré-preenchida (o usuário clica e envia). */
export function buildWhatsAppLink(mensagem: string): string {
  return `https://wa.me/${WHATSAPP_NUMERO}?text=${encodeURIComponent(mensagem)}`;
}

export interface MensagemTreinoNovoInput {
  alunoNome: string;
  treinoNome: string;
  personalNome: string;
  academiaNome?: string;
}

/** Texto para avisar o aluno que o personal montou um treino novo. */
export function montarMensagemTreinoNovo(input: MensagemTreinoNovoInput): string {
  const academia = input.academiaNome ? ` da ${input.academiaNome}` : '';
  return [
    `Olá, ${input.alunoNome}!`,
    ``,
    `Seu treino novo já está pronto${academia}: ${input.treinoNome}.`,
    `Quem montou foi ${input.personalNome}.`,
    ``,
    `Abre o app da academia para ver os exercícios e começar hoje.`,
  ].join('\n');
}

export interface MensagemLembreteInput {
  alunoNome: string;
  treinoNome: string;
}

/** Texto de lembrete do treino do dia (para o personal enviar manualmente). */
export function montarMensagemLembrete(input: MensagemLembreteInput): string {
  return [
    `Olá, ${input.alunoNome}!`,
    ``,
    `Lembrete do treino de hoje: ${input.treinoNome}.`,
    ``,
    `Te esperamos na academia!`,
  ].join('\n');
}

export interface MensagemPagamentoPendenteInput {
  academiaNome: string;
}

/** Texto para a WBMonster avisar a academia que a mensalidade está pendente. */
export function montarMensagemPagamentoPendente(input: MensagemPagamentoPendenteInput): string {
  return [
    `Olá! Aqui é a WBMonster, sobre a assinatura da ${input.academiaNome}.`,
    ``,
    `A mensalidade está com pagamento pendente.`,
    `Você pode regularizar pelo link de pagamento ou falar com a gente por aqui.`,
  ].join('\n');
}

export interface MensagemAlunoInativoInput {
  alunoNome: string;
  diasSemTreinar: number;
}

/** Texto para o personal retomar contato com um aluno sem treinar. */
export function montarMensagemAlunoInativo(input: MensagemAlunoInativoInput): string {
  return [
    `Olá, ${input.alunoNome}!`,
    ``,
    `Faz ${input.diasSemTreinar} dias que você não treina. Está tudo bem?`,
    `Quer que a gente ajuste seu treino para voltar no seu ritmo?`,
  ].join('\n');
}

/**
 * Gatilhos desenhados (nenhum dispara sozinho — todos dependem de um
 * clique manual do admin ou do personal no painel):
 * 1. Treino novo — personal salva um treino e o painel mostra o link
 *    pronto para avisar o aluno.
 * 2. Lembrete do dia — lista de alunos com treino hoje, com link por aluno.
 * 3. Pagamento pendente — a WBMonster avisa a academia (mensagem acima).
 * 4. Aluno inativo — personal vê alunos sem sessão há 14+ dias e retoma.
 *
 * Telefone do aluno (08/12/2026): a tabela users agora tem a coluna
 * telefone, opcional e com consentimento LGPD no cadastro. Com ele,
 * buildWhatsAppLinkParaAluno monta o link wa.me DIRETO para o aluno —
 * o personal/admin clica e envia manualmente, nada dispara sozinho.
 * Sem telefone, só o link genérico da academia existe.
 */
export const WHATSAPP_GATILHOS = [
  'treino_novo',
  'lembrete_do_dia',
  'pagamento_pendente',
  'aluno_inativo',
] as const;
