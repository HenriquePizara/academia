// Fase 6 financeiro — regras puras (centavos, validação, relatórios, CSV),
// sem banco. Queries em financeiro-queries.ts.
//
// Valores SEMPRE em centavos (inteiro), nunca float. Saque e contestação
// são só registro/acompanhamento interno: nenhum dinheiro se move aqui e
// nenhuma API de pagamento é chamada (Mercado Pago sem credenciais por
// decisão do Henrique; KYC fica com o provedor).
import { parseData, textoLimpo } from './prescricao';

export const FINANCEIRO_TIPOS = [
  'transacao', 'cobranca', 'marcar_paga', 'cancelar_transacao',
  'estornar_transacao', 'saque', 'decidir_saque', 'contestacao',
  'atualizar_contestacao',
] as const;
export type FinanceiroTipo = (typeof FINANCEIRO_TIPOS)[number];
export const isFinanceiroTipo = (v: unknown): v is FinanceiroTipo =>
  typeof v === 'string' && (FINANCEIRO_TIPOS as readonly string[]).includes(v);

export const TRANSACAO_TIPOS = ['RECEITA', 'DESPESA'] as const;
export const TRANSACAO_ORIGENS = ['MANUAL', 'MENSALIDADE', 'PEDIDO', 'ASSINATURA'] as const;
export const TRANSACAO_STATUS = ['PENDENTE', 'PAGO', 'CANCELADO', 'ESTORNADO'] as const;
export const TRANSACAO_METODOS = [
  'PIX', 'CARTAO', 'BOLETO', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO',
] as const;
export const SAQUE_STATUS = ['SOLICITADA', 'APROVADA', 'RECUSADA', 'PAGA'] as const;
export const CONTESTACAO_STATUS = ['ABERTA', 'EM_ANALISE', 'GANHA', 'PERDIDA'] as const;

export type TransacaoTipo = (typeof TRANSACAO_TIPOS)[number];
export type TransacaoStatus = (typeof TRANSACAO_STATUS)[number];
export type SaqueStatus = (typeof SAQUE_STATUS)[number];
export type ContestacaoStatus = (typeof CONTESTACAO_STATUS)[number];

const umDe = <T extends readonly string[]>(lista: T) =>
  (v: unknown): v is T[number] =>
    typeof v === 'string' && (lista as readonly string[]).includes(v);
export const isTransacaoTipo = umDe(TRANSACAO_TIPOS);
export const isTransacaoOrigem = umDe(TRANSACAO_ORIGENS);
export const isTransacaoStatus = umDe(TRANSACAO_STATUS);
export const isTransacaoMetodo = umDe(TRANSACAO_METODOS);
export const isSaqueStatus = umDe(SAQUE_STATUS);
export const isContestacaoStatus = umDe(CONTESTACAO_STATUS);

export const TRANSACAO_STATUS_LABEL: Record<TransacaoStatus, string> = {
  PENDENTE: 'Pendente', PAGO: 'Pago', CANCELADO: 'Cancelado', ESTORNADO: 'Estornado',
};
export const METODO_LABEL: Record<string, string> = {
  PIX: 'Pix', CARTAO: 'Cartão', BOLETO: 'Boleto', DINHEIRO: 'Dinheiro',
  TRANSFERENCIA: 'Transferência', OUTRO: 'Outro',
};
export const SAQUE_STATUS_LABEL: Record<SaqueStatus, string> = {
  SOLICITADA: 'Solicitada', APROVADA: 'Aprovada', RECUSADA: 'Recusada',
  PAGA: 'Paga manualmente',
};
export const CONTESTACAO_STATUS_LABEL: Record<ContestacaoStatus, string> = {
  ABERTA: 'Aberta', EM_ANALISE: 'Em análise', GANHA: 'Ganha', PERDIDA: 'Perdida',
};

/**
 * Valor em reais -> centavos inteiros. Aceita "149,90", "149.90",
 * "R$ 1.234,56", 149.9. Rejeita zero/negativo e mais de 2 casas decimais
 * (sem arredondamento silencioso de dinheiro).
 */
export function parseValorCentavos(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  let s: string;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    s = String(v);
  } else if (typeof v === 'string') {
    s = v.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  } else return null;
  const m = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const centavos = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  return centavos > 0 && centavos <= 100_000_000_00 ? centavos : null;
}

/** Centavos já inteiros (campo valorCentavos): só inteiro positivo. */
export function centavosInteiros(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 100_000_000_00
    ? n
    : null;
}

/** valorCentavos tem precedência; senão `valor` em reais. */
export function valorDosDados(d: Record<string, unknown>): number | null {
  if (d.valorCentavos !== undefined && d.valorCentavos !== null && d.valorCentavos !== '') {
    return centavosInteiros(d.valorCentavos);
  }
  return parseValorCentavos(d.valor);
}

export function formatarCentavos(centavos: number): string {
  const sinal = centavos < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(centavos));
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal}R$ ${reais},${String(abs % 100).padStart(2, '0')}`;
}

export const hojeISO = () => new Date().toISOString().slice(0, 10);

/** Mês válido 'aaaa-mm' ou o mês atual. */
export function parseMes(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : hojeISO().slice(0, 7);
}

export interface TransacaoResumo {
  tipo: string;
  categoria: string;
  clienteId: string | null;
  clienteNome?: string | null;
  valorCentavos: number;
  status: string;
  vencimento: string | null;
  pagoEm: string | null;
}

/** Inadimplente: receita pendente com vencimento antes de hoje. */
export function ehInadimplente(t: TransacaoResumo, hoje = hojeISO()): boolean {
  return t.tipo === 'RECEITA' && t.status === 'PENDENTE'
    && Boolean(t.vencimento) && (t.vencimento as string) < hoje;
}

const noMes = (data: string | null, mes: string) =>
  Boolean(data) && (data as string).slice(0, 7) === mes;

/**
 * Resumo do mês (centavos): recebido = receita paga com pagoEm no mês
 * (fallback vencimento); despesas = despesa paga no mês; aReceber =
 * receita pendente vencendo no mês; vencido = receita pendente vencida
 * (qualquer mês, é o estoque de inadimplência); saldo = recebido-despesas.
 */
export function resumoFinanceiro(
  transacoes: TransacaoResumo[], mes: string, hoje = hojeISO(),
) {
  let recebido = 0, despesas = 0, aReceber = 0, vencido = 0, aPagar = 0;
  for (const t of transacoes) {
    const dataPagamento = t.pagoEm ?? t.vencimento;
    if (t.status === 'PAGO' && noMes(dataPagamento, mes)) {
      if (t.tipo === 'RECEITA') recebido += t.valorCentavos;
      else if (t.tipo === 'DESPESA') despesas += t.valorCentavos;
    }
    if (t.status === 'PENDENTE' && t.tipo === 'RECEITA') {
      if (ehInadimplente(t, hoje)) vencido += t.valorCentavos;
      else if (noMes(t.vencimento, mes)) aReceber += t.valorCentavos;
    }
    if (t.status === 'PENDENTE' && t.tipo === 'DESPESA' && noMes(t.vencimento, mes)) {
      aPagar += t.valorCentavos;
    }
  }
  return { mes, recebido, despesas, aReceber, vencido, aPagar, saldo: recebido - despesas };
}

function agrupar(
  transacoes: TransacaoResumo[],
  chave: (t: TransacaoResumo) => string,
) {
  const mapa = new Map<string, { chave: string; recebido: number; despesas: number; pendente: number; total: number }>();
  for (const t of transacoes) {
    if (t.status === 'CANCELADO' || t.status === 'ESTORNADO') continue;
    const k = chave(t);
    const atual = mapa.get(k) ?? { chave: k, recebido: 0, despesas: 0, pendente: 0, total: 0 };
    if (t.status === 'PAGO' && t.tipo === 'RECEITA') atual.recebido += t.valorCentavos;
    if (t.status === 'PAGO' && t.tipo === 'DESPESA') atual.despesas += t.valorCentavos;
    if (t.status === 'PENDENTE') atual.pendente += t.valorCentavos;
    atual.total += 1;
    mapa.set(k, atual);
  }
  return [...mapa.values()].sort((a, b) => b.recebido + b.pendente - (a.recebido + a.pendente));
}

export const porCategoria = (ts: TransacaoResumo[]) => agrupar(ts, (t) => t.categoria);
export const porCliente = (ts: TransacaoResumo[]) =>
  agrupar(ts.filter((t) => t.clienteId), (t) => t.clienteNome ?? 'Cliente');

const csvCampo = (v: unknown) => {
  const s = String(v ?? '');
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV pt-BR (separador ;, valor com vírgula decimal) das transações. */
export function csvTransacoes(transacoes: Array<TransacaoResumo & {
  descricao: string; origem: string; metodo: string | null;
  referenciaExterna: string | null;
}>): string {
  const linhas = [
    'tipo;categoria;descricao;cliente;valor;status;origem;metodo;vencimento;pago_em;referencia',
    ...transacoes.map((t) => [
      t.tipo, t.categoria, t.descricao, t.clienteNome ?? '',
      (t.valorCentavos / 100).toFixed(2).replace('.', ','),
      t.status, t.origem, t.metodo ?? '', t.vencimento ?? '', t.pagoEm ?? '',
      t.referenciaExterna ?? '',
    ].map(csvCampo).join(';')),
  ];
  return linhas.join('\n') + '\n';
}

/**
 * Destino de saque só mascarado: sequência longa de dígitos (chave Pix
 * telefone/CPF, conta) vira •••• + últimos 4. Apelido sem dígitos passa.
 * O valor completo nunca é gravado.
 */
export function mascararDestino(v: unknown): string | null {
  const s = textoLimpo(v, 120);
  if (!s) return null;
  return s.replace(/[\d][\d.\-/ ]{5,}\d/g, (trecho) => {
    const digitos = trecho.replace(/\D/g, '');
    return digitos.length >= 7 ? `••••${digitos.slice(-4)}` : trecho;
  });
}

/** Transições permitidas de status (sem pular etapa nem reabrir fechado). */
export function transicaoValida(
  entidade: 'transacao' | 'saque' | 'contestacao', de: string, para: string,
): boolean {
  const mapa: Record<string, Record<string, string[]>> = {
    transacao: {
      PENDENTE: ['PAGO', 'CANCELADO'],
      PAGO: ['ESTORNADO'],
      CANCELADO: [], ESTORNADO: [],
    },
    saque: {
      SOLICITADA: ['APROVADA', 'RECUSADA'],
      APROVADA: ['PAGA'],
      RECUSADA: [], PAGA: [],
    },
    contestacao: {
      ABERTA: ['EM_ANALISE', 'GANHA', 'PERDIDA'],
      EM_ANALISE: ['GANHA', 'PERDIDA'],
      GANHA: [], PERDIDA: [],
    },
  };
  return (mapa[entidade][de] ?? []).includes(para);
}

type Resultado<T> = { ok: true; dados: T } | { ok: false; erro: string };
const erro = (msg: string) => ({ ok: false as const, erro: msg });

export function validarTransacao(d: Record<string, unknown>, cobranca = false) {
  const tipo = cobranca ? 'RECEITA' : d.tipo;
  if (!isTransacaoTipo(tipo)) return erro('Tipo deve ser RECEITA ou DESPESA');
  const valorCentavos = valorDosDados(d);
  if (valorCentavos === null) return erro('Valor inválido (use ex.: 149,90)');
  const categoria = textoLimpo(d.categoria, 80)
    ?? (cobranca ? 'Mensalidade' : null);
  if (!categoria) return erro('Categoria é obrigatória');
  const descricao = textoLimpo(d.descricao, 255)
    ?? (cobranca ? 'Mensalidade' : null);
  if (!descricao) return erro('Descrição é obrigatória');
  const origem = cobranca ? 'MENSALIDADE' : (d.origem ?? 'MANUAL');
  if (!isTransacaoOrigem(origem)) return erro('Origem inválida');
  const status = cobranca ? 'PENDENTE' : (d.status ?? 'PENDENTE');
  if (!isTransacaoStatus(status)) return erro('Status inválido');
  const metodo = d.metodo ? d.metodo : null;
  if (metodo !== null && !isTransacaoMetodo(metodo)) return erro('Método inválido');
  const vencimento = d.vencimento ? parseData(d.vencimento) : null;
  if (d.vencimento && !vencimento) return erro('Vencimento inválido');
  if (cobranca && !vencimento) return erro('Cobrança precisa de vencimento');
  const pagoEm = d.pagoEm ? parseData(d.pagoEm) : (status === 'PAGO' ? hojeISO() : null);
  if (d.pagoEm && !pagoEm) return erro('Data de pagamento inválida');
  return {
    ok: true as const,
    dados: {
      tipo, categoria, descricao, valorCentavos, origem, status,
      metodo: metodo as string | null, vencimento,
      pagoEm: status === 'PAGO' ? pagoEm : null,
      referenciaExterna: textoLimpo(d.referenciaExterna, 128),
      observacoes: textoLimpo(d.observacoes, 2000),
    },
  } satisfies Resultado<Record<string, unknown>>;
}

export function validarSaque(d: Record<string, unknown>) {
  const valorCentavos = valorDosDados(d);
  if (valorCentavos === null) return erro('Valor do saque inválido (use ex.: 500,00)');
  const destinoMascarado = mascararDestino(d.destino ?? d.destinoMascarado);
  if (!destinoMascarado) return erro('Destino do saque é obrigatório (apelido ou chave, será mascarado)');
  return {
    ok: true as const,
    dados: { valorCentavos, destinoMascarado, observacoes: textoLimpo(d.observacoes, 2000) },
  };
}

export function validarContestacao(d: Record<string, unknown>) {
  const motivo = textoLimpo(d.motivo, 255);
  if (!motivo) return erro('Motivo da contestação é obrigatório');
  const valorCentavos = valorDosDados(d);
  if (valorCentavos === null) return erro('Valor da contestação inválido');
  const prazo = d.prazo ? parseData(d.prazo) : null;
  if (d.prazo && !prazo) return erro('Prazo inválido');
  const status = d.status ?? 'ABERTA';
  if (!isContestacaoStatus(status)) return erro('Status de contestação inválido');
  return {
    ok: true as const,
    dados: {
      motivo, valorCentavos, prazo, status,
      referenciaExterna: textoLimpo(d.referenciaExterna, 128),
      observacoes: textoLimpo(d.observacoes, 2000),
    },
  };
}
