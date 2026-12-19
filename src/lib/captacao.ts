// Fase D (WebDiet — captação e retenção): regras puras, sem banco.
// Pré-avaliação pública (PAR-Q de triagem), lead de aula experimental,
// régua de retenção (aniversário/sumido/inadimplente/lembrete) e
// estatísticas. Queries em captacao-queries.ts.
//
// REGRA DURA do Henrique: WhatsApp só manual. Aqui só nasce texto +
// link wa.me para o humano clicar; nenhum disparo automático existe.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { emailValido, normalizarEmail } from './clientes';
import { diasEntre, statusAdesao } from './adesao';
import { ehInadimplente, formatarCentavos } from './financeiro';
import { parseData, parseHorario, textoLimpo } from './prescricao';
import { buildWhatsAppLinkParaAluno, normalizarTelefone } from './telefone';

// ------------------------------------------------------------------ PAR-Q
// PAR-Q clássico (7 perguntas). É TRIAGEM para a primeira conversa com
// o treinador — não é diagnóstico nem liberação médica. Qualquer "sim"
// acende o alerta para o treinador orientar avaliação médica antes de
// treinar forte, como manda o próprio questionário.
export const PARQ_PERGUNTAS = [
  'Algum médico já disse que você tem problema no coração e que só deve fazer atividade física com recomendação médica?',
  'Você sente dor no peito quando faz atividade física?',
  'No último mês, você sentiu dor no peito mesmo sem fazer atividade física?',
  'Você perde o equilíbrio por tontura ou já perdeu a consciência alguma vez?',
  'Você tem algum problema ósseo ou articular que pode piorar com atividade física?',
  'Algum médico já receitou remédio para sua pressão arterial ou para o coração?',
  'Você conhece alguma outra razão pela qual não deveria fazer atividade física?',
] as const;

export const OBJETIVOS = [
  'Emagrecer', 'Ganhar massa muscular', 'Condicionamento e saúde',
  'Performance esportiva', 'Reabilitação / voltar a treinar', 'Outro',
] as const;

// ------------------------------------------------------------- anti-spam
/**
 * Anti-spam básico dos formulários públicos: honeypot (campo escondido
 * que humano não preenche) + tempo mínimo de preenchimento. O carimbo
 * de abertura é emitido e ASSINADO (HMAC) pelo servidor ao renderizar
 * a página: bot não forja carimbo antigo nem depende do relógio do
 * cliente. A barreira forte segue sendo o rate limit por IP na API.
 */
export const TEMPO_MINIMO_FORM_MS = 2_500;

function assinarCarimbo(abertoEm: number, segredo: string): string {
  return createHmac('sha256', segredo).update(`formulario:${abertoEm}`).digest('hex');
}

/** Token do formulário público: "<abertoEm>.<hmac>" emitido no servidor. */
export function criarTokenFormulario(segredo: string, agoraMs: number = Date.now()): string {
  return `${agoraMs}.${assinarCarimbo(agoraMs, segredo)}`;
}

export function checarAntiSpam(
  d: Record<string, unknown>,
  agoraMs: number = Date.now(),
  segredo?: string | null,
): string | null {
  const honeypot = typeof d.site === 'string' ? d.site.trim() : '';
  if (honeypot) return 'Envio recusado';
  let abertoEm: number;
  if (segredo) {
    const token = typeof d.formularioToken === 'string' ? d.formularioToken : '';
    const [carimbo, assinatura] = token.split('.');
    abertoEm = Number(carimbo);
    if (!Number.isFinite(abertoEm) || abertoEm <= 0 || !assinatura) {
      return 'Envio recusado: recarregue a página e tente de novo';
    }
    const esperada = Buffer.from(assinarCarimbo(abertoEm, segredo));
    const recebida = Buffer.from(assinatura);
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) {
      return 'Envio recusado: recarregue a página e tente de novo';
    }
  } else {
    // Sem segredo configurado (dev local): carimbo simples do cliente.
    abertoEm = Number(d.formularioAbertoEm);
    if (!Number.isFinite(abertoEm) || abertoEm <= 0) {
      return 'Envio recusado: recarregue a página e tente de novo';
    }
  }
  const decorrido = agoraMs - abertoEm;
  if (decorrido < TEMPO_MINIMO_FORM_MS) return 'Envio rápido demais: confira os dados e tente de novo';
  if (decorrido > 24 * 60 * 60_000) return 'Formulário expirado: recarregue a página e tente de novo';
  return null;
}

/** Slug público válido: minúsculas, dígitos e hífen (nada de enumerar). */
export function slugValido(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(slug);
}

function contatoValidado(d: Record<string, unknown>) {
  const nome = textoLimpo(d.nome, 255);
  if (!nome || nome.length < 2) throw new Error('Nome é obrigatório');
  const email = normalizarEmail(typeof d.email === 'string' ? d.email : null);
  if (email && !emailValido(email)) throw new Error('E-mail inválido');
  const telefoneBruto = typeof d.telefone === 'string' ? d.telefone.trim() : '';
  const telefone = telefoneBruto ? normalizarTelefone(telefoneBruto) : null;
  if (telefoneBruto && !telefone) throw new Error('WhatsApp inválido: informe DDD + número');
  if (!email && !telefone) throw new Error('Informe WhatsApp ou e-mail para a academia responder');
  return { nome, email, telefone };
}

export interface PreAvaliacaoValidada {
  nome: string; email: string | null; telefone: string | null;
  objetivo: string | null; historicoTreino: string | null;
  historicoSaude: string | null; parq: boolean[]; parqAlerta: boolean;
}

/** Valida a pré-avaliação pública; lança Error em pt-BR quando inválida. */
export function validarPreAvaliacao(d: Record<string, unknown>): PreAvaliacaoValidada {
  const contato = contatoValidado(d);
  const objetivo = textoLimpo(d.objetivo, 120);
  if (!objetivo) throw new Error('Conte seu objetivo principal');
  if (!Array.isArray(d.parq) || d.parq.length !== PARQ_PERGUNTAS.length
    || !d.parq.every((v) => typeof v === 'boolean')) {
    throw new Error('Responda as 7 perguntas do PAR-Q (sim ou não)');
  }
  const parq = d.parq as boolean[];
  return {
    ...contato,
    objetivo,
    historicoTreino: textoLimpo(d.historicoTreino, 2000),
    historicoSaude: textoLimpo(d.historicoSaude, 2000),
    parq,
    parqAlerta: parq.some(Boolean),
  };
}

export interface LeadExperimentalValidado {
  nome: string; email: string | null; telefone: string | null;
  horarioPreferido: string | null; dataPreferida: string | null;
  mensagem: string | null;
}

/** Valida o pedido de aula experimental da página pública. */
export function validarLeadExperimental(
  d: Record<string, unknown>,
  hojeISO: string = new Date().toISOString().slice(0, 10),
): LeadExperimentalValidado {
  const contato = contatoValidado(d);
  const horarioPreferido = textoLimpo(d.horarioPreferido, 80);
  const dataPreferida = d.dataPreferida ? parseData(d.dataPreferida) : null;
  if (d.dataPreferida && !dataPreferida) throw new Error('Data preferida inválida');
  if (dataPreferida) {
    const dias = diasEntre(hojeISO, dataPreferida);
    if (dias < 0) throw new Error('Data preferida já passou');
    if (dias > 90) throw new Error('Data preferida muito distante (máximo 90 dias)');
  }
  if (!horarioPreferido && !dataPreferida) {
    throw new Error('Informe o horário ou a data que prefere para a aula experimental');
  }
  // Horário solto "18:30" também vira hora do agendamento interno.
  const hora = horarioPreferido ? parseHorario(horarioPreferido) : null;
  return {
    ...contato,
    horarioPreferido: hora ?? horarioPreferido,
    dataPreferida,
    mensagem: textoLimpo(d.mensagem, 1000),
  };
}

// ------------------------------------------------------- régua de retenção
export const RETENCAO_TIPOS = ['aniversario', 'retorno', 'cobranca', 'lembrete'] as const;
export type RetencaoTipo = (typeof RETENCAO_TIPOS)[number];
export const isRetencaoTipo = (v: unknown): v is RetencaoTipo =>
  typeof v === 'string' && (RETENCAO_TIPOS as readonly string[]).includes(v);

export const RETENCAO_LABEL: Record<RetencaoTipo, string> = {
  aniversario: 'Aniversário',
  retorno: 'Retorno de quem sumiu',
  cobranca: 'Cobrança amigável',
  lembrete: 'Lembrete',
};

/** Nome fixo do template editável do tenant (templates_mensagem). */
export const RETENCAO_TEMPLATE_NOME: Record<RetencaoTipo, string> = {
  aniversario: 'Retenção — Aniversário',
  retorno: 'Retenção — Retorno',
  cobranca: 'Retenção — Cobrança',
  lembrete: 'Retenção — Lembrete',
};

/**
 * Modelos padrão (editáveis pelo tenant). Variáveis: {nome},
 * {primeiro_nome}, {academia}, {valor}, {vencimento}, {dias}.
 * A sintaxe {{nome}} dos templates da Fase 5 também é aceita.
 */
export const MODELOS_RETENCAO_PADRAO: Record<RetencaoTipo, string> = {
  aniversario:
    'Olá, {primeiro_nome}! A equipe da {academia} te deseja um feliz aniversário! '
    + 'Que seu novo ano venha com muita saúde e treino. Passa aqui para comemorar com a gente!',
  retorno:
    'Olá, {primeiro_nome}! Sentimos sua falta na {academia} — faz {dias} dias que você não registra treino. '
    + 'Está tudo bem? Quer que a gente ajuste seu treino para você voltar no seu ritmo?',
  cobranca:
    'Olá, {primeiro_nome}! Passando para lembrar da mensalidade da {academia} no valor de {valor}, '
    + 'vencida em {vencimento}. Se já pagou, desconsidere. Qualquer dúvida, fala com a gente por aqui!',
  lembrete:
    'Olá, {primeiro_nome}! Lembrete da {academia}: seu treino te espera. '
    + 'Bora manter a sequência? Qualquer imprevisto, avisa a gente.',
};

export interface ModeloVars {
  nome?: string | null; academia?: string | null;
  valorCentavos?: number | null; vencimento?: string | null;
  dias?: number | null;
}

const fmtDataBR = (iso: string | null | undefined) =>
  (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Renderiza modelo de retenção; variável sem valor fica como está. */
export function renderizarModeloRetencao(texto: string, vars: ModeloVars): string {
  const nome = (vars.nome ?? '').trim();
  const valores: Record<string, string> = {
    nome,
    primeiro_nome: nome.split(/\s+/)[0] ?? '',
    academia: (vars.academia ?? '').trim(),
    valor: vars.valorCentavos != null ? formatarCentavos(vars.valorCentavos) : '',
    vencimento: fmtDataBR(vars.vencimento),
    dias: vars.dias != null ? String(vars.dias) : '',
  };
  return String(texto ?? '').replace(/\{\{?\s*([a-z_]+)\s*\}?\}/gi, (original, chave) => {
    const valor = valores[String(chave).toLowerCase()];
    return valor ? valor : original;
  });
}

/** Texto pronto + link wa.me MANUAL (humano clica; nada dispara). */
export function mensagemRetencao(
  tipo: RetencaoTipo,
  modelo: string | null | undefined,
  vars: ModeloVars & { telefone?: string | null },
) {
  const texto = renderizarModeloRetencao(modelo?.trim() || MODELOS_RETENCAO_PADRAO[tipo], vars);
  return { texto, whatsappLink: buildWhatsAppLinkParaAluno(vars.telefone, texto), envioManual: true as const };
}

/**
 * Dias até o próximo aniversário (0 = hoje). 29/02 em ano sem bissexto
 * cai em 28/02. Null sem data de nascimento válida.
 */
export function diasParaAniversario(
  dataNascimento: string | null | undefined,
  hojeISO: string,
): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataNascimento ?? '');
  if (!m) return null;
  const mes = Number(m[2]); const dia = Number(m[3]);
  const anoHoje = Number(hojeISO.slice(0, 4));
  const candidato = (ano: number) => {
    const bissexto = ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0);
    const d = mes === 2 && dia === 29 && !bissexto ? 28 : dia;
    return `${ano}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  let alvo = candidato(anoHoje);
  if (alvo < hojeISO) alvo = candidato(anoHoje + 1);
  return diasEntre(hojeISO, alvo);
}

// ------------------------------------------------------------- estatísticas
export interface ClienteEstatistica {
  etapa: string; createdAt: string; ultimoRegistro: string | null;
}
export interface DiarioEstatistica { data: string; treinoFeito?: boolean | null }
export interface TransacaoEstatistica {
  tipo: string; status: string; valorCentavos: number; vencimento: string | null;
}

const isoMenosDias = (hojeISO: string, dias: number) => {
  const d = new Date(`${hojeISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

/** Percentual 0–100 arredondado; denominador zero devolve null. */
export function percentual(parte: number, total: number): number | null {
  if (!total) return null;
  return Math.round((parte / total) * 100);
}

/**
 * Estatísticas da Fase D a partir de listas já filtradas por tenant/
 * visibilidade. Ativo = em atendimento/acompanhamento (pré-cadastro é
 * lead, inativo saiu). Sumido reaproveita o risco da Fase C (7+ dias
 * sem diário, ou nunca registrou sendo aluno ativo).
 */
export function agregarEstatisticas(input: {
  clientes: ClienteEstatistica[];
  diario: DiarioEstatistica[];
  transacoes: TransacaoEstatistica[];
  execucoes30d?: number;
  hojeISO: string;
}) {
  const { clientes, diario, transacoes, hojeISO } = input;
  const corte30 = isoMenosDias(hojeISO, 29);
  const corte90 = isoMenosDias(hojeISO, 89);
  const ativos = clientes.filter(
    (c) => c.etapa === 'EM_ATENDIMENTO' || c.etapa === 'EM_ACOMPANHAMENTO',
  );
  const statusAtivos = ativos.map((c) => statusAdesao(c.ultimoRegistro, hojeISO).status);
  const sumidos = statusAtivos.filter((s) => s === 'sumiu' || s === 'nunca').length;
  const emDia = statusAtivos.filter((s) => s === 'em_dia').length;
  const atencao = statusAtivos.filter((s) => s === 'atencao').length;
  const diario30 = diario.filter((d) => d.data >= corte30 && d.data <= hojeISO);
  const diario90 = diario.filter((d) => d.data >= corte90 && d.data <= hojeISO);
  const inadimplentes = transacoes.filter((t) => ehInadimplente(
    { tipo: t.tipo, status: t.status, valorCentavos: t.valorCentavos, vencimento: t.vencimento, pagoEm: null, categoria: '', clienteId: null },
    hojeISO,
  ));
  // Série: novos clientes por mês, últimos 6 meses (inclusive o atual).
  const meses: { mes: string; rotulo: string; novos: number }[] = [];
  const base = new Date(`${hojeISO.slice(0, 7)}-15T12:00:00Z`);
  for (let i = 5; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCMonth(d.getUTCMonth() - i);
    const mes = d.toISOString().slice(0, 7);
    meses.push({
      mes,
      rotulo: mes.split('-').reverse().join('/'),
      novos: clientes.filter((c) => c.createdAt.slice(0, 7) === mes).length,
    });
  }
  // Série: registros do diário por semana, últimas 8 semanas.
  const semanas: { rotulo: string; registros: number; treinos: number }[] = [];
  for (let i = 7; i >= 0; i--) {
    const fim = isoMenosDias(hojeISO, i * 7);
    const inicio = isoMenosDias(fim, 6);
    const daSemana = diario.filter((d) => d.data >= inicio && d.data <= fim);
    semanas.push({
      rotulo: fmtDataBR(inicio).slice(0, 5),
      registros: daSemana.length,
      treinos: daSemana.filter((d) => d.treinoFeito === true).length,
    });
  }
  return {
    hoje: hojeISO,
    clientesTotal: clientes.length,
    leads: clientes.filter((c) => c.etapa === 'PRE_CADASTRO').length,
    ativos: ativos.length,
    inativos: clientes.filter((c) => c.etapa === 'INATIVO').length,
    novos30d: clientes.filter((c) => c.createdAt.slice(0, 10) >= corte30).length,
    novos90d: clientes.filter((c) => c.createdAt.slice(0, 10) >= corte90).length,
    frequencia: {
      registros30d: diario30.length,
      treinos30d: diario30.filter((d) => d.treinoFeito === true).length,
      registros90d: diario90.length,
      treinos90d: diario90.filter((d) => d.treinoFeito === true).length,
      execucoes30d: input.execucoes30d ?? 0,
    },
    retencao: {
      emDia, atencao, sumidos,
      percentualRetidos: percentual(emDia + atencao, ativos.length),
    },
    inadimplencia: {
      quantidade: inadimplentes.length,
      valorCentavos: inadimplentes.reduce((s, t) => s + t.valorCentavos, 0),
    },
    serieNovosPorMes: meses,
    serieFrequenciaSemanal: semanas,
  };
}
