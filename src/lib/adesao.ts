// Fase C — adesão do aluno: regras puras (sem banco).
// Diário (diario_registros), metas/hábitos com check diário e streak,
// status de adesão para o painel do professor (alerta de churn) e as
// travas anti-spam das notificações. Queries em adesao-queries.ts.
import { numeroNaFaixa, textoLimpo } from './prescricao';

export const META_TIPOS = ['AGUA', 'PASSOS', 'SONO', 'HABITO'] as const;
export type MetaTipo = (typeof META_TIPOS)[number];
export const META_TIPO_LABEL: Record<MetaTipo, string> = {
  AGUA: 'Água',
  PASSOS: 'Passos',
  SONO: 'Sono',
  HABITO: 'Hábito',
};
export const isMetaTipo = (v: unknown): v is MetaTipo =>
  typeof v === 'string' && (META_TIPOS as readonly string[]).includes(v);

/** Unidade padrão por tipo, quando o formulário não informa. */
export const META_UNIDADE_PADRAO: Record<MetaTipo, string | null> = {
  AGUA: 'ml',
  PASSOS: 'passos',
  SONO: 'h',
  HABITO: null,
};

export interface MetaValidada {
  titulo: string;
  descricao: string | null;
  tipo: MetaTipo;
  alvo: number | null;
  unidade: string | null;
}

/** Valida/normaliza uma meta; lança Error em pt-BR quando inválida. */
export function validarMeta(d: Record<string, unknown>): MetaValidada {
  const titulo = textoLimpo(d.titulo, 160);
  if (!titulo) throw new Error('Título da meta é obrigatório');
  const tipo = isMetaTipo(d.tipo) ? d.tipo : 'HABITO';
  const alvoBruto = d.alvo === '' || d.alvo === null || d.alvo === undefined
    ? null
    : numeroNaFaixa(d.alvo, 0.01, 1_000_000);
  if (d.alvo !== '' && d.alvo !== null && d.alvo !== undefined && alvoBruto === null) {
    throw new Error('Alvo da meta inválido');
  }
  return {
    titulo,
    descricao: textoLimpo(d.descricao, 2000),
    tipo,
    alvo: alvoBruto,
    unidade: textoLimpo(d.unidade, 30) ?? META_UNIDADE_PADRAO[tipo],
  };
}

const DIA_MS = 86_400_000;
const paraMs = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).getTime();
const isoDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Dias inteiros de `de` até `ate` (positivo quando `ate` é depois). */
export function diasEntre(de: string, ate: string): number {
  return Math.round((paraMs(ate) - paraMs(de)) / DIA_MS);
}

/**
 * Streak (sequência) de checks feitos terminando hoje — ou ontem, para
 * o dia ainda não marcado não zerar a sequência logo de manhã. Datas
 * duplicadas/futuras são ignoradas.
 */
export function streakChecks(datasFeitas: string[], hojeISO: string): number {
  const feitas = new Set(
    datasFeitas.map((d) => d.slice(0, 10)).filter((d) => d <= hojeISO),
  );
  let cursor = paraMs(hojeISO);
  if (!feitas.has(isoDe(cursor))) cursor -= DIA_MS; // tolerância: ontem
  let streak = 0;
  while (feitas.has(isoDe(cursor))) {
    streak++;
    cursor -= DIA_MS;
  }
  return streak;
}

export type StatusAdesao = 'em_dia' | 'atencao' | 'sumiu' | 'nunca';
export const STATUS_ADESAO_LABEL: Record<StatusAdesao, string> = {
  em_dia: 'Em dia',
  atencao: 'Atenção',
  sumiu: 'Sumiu — risco de churn',
  nunca: 'Nunca registrou',
};

/** Limiares do alerta: 3+ dias sem registrar = atenção; 7+ = sumiu. */
export const DIAS_ATENCAO = 3;
export const DIAS_SUMIU = 7;

export function statusAdesao(
  ultimoRegistro: string | null,
  hojeISO: string,
): { status: StatusAdesao; diasSemRegistrar: number | null } {
  if (!ultimoRegistro) return { status: 'nunca', diasSemRegistrar: null };
  const dias = Math.max(0, diasEntre(ultimoRegistro, hojeISO));
  const status: StatusAdesao = dias >= DIAS_SUMIU
    ? 'sumiu'
    : dias >= DIAS_ATENCAO
      ? 'atencao'
      : 'em_dia';
  return { status, diasSemRegistrar: dias };
}

export interface RegistroDiarioResumo {
  data: string;
  refeicaoFeita?: boolean | null;
  treinoFeito?: boolean | null;
  pesoKg?: string | number | null;
}

/** Resumo dos últimos 7 dias (inclusive hoje) a partir do diário. */
export function resumoUltimos7Dias(
  registros: RegistroDiarioResumo[],
  hojeISO: string,
) {
  const limite = isoDe(paraMs(hojeISO) - 6 * DIA_MS);
  const janela = registros.filter((r) => r.data >= limite && r.data <= hojeISO);
  const ultimoPeso = [...registros]
    .filter((r) => r.pesoKg !== null && r.pesoKg !== undefined && r.data <= hojeISO)
    .sort((a, b) => b.data.localeCompare(a.data))[0];
  return {
    registros7d: janela.length,
    refeicoes7d: janela.filter((r) => r.refeicaoFeita === true).length,
    treinos7d: janela.filter((r) => r.treinoFeito === true).length,
    ultimoPesoKg: ultimoPeso ? Number(ultimoPeso.pesoKg) : null,
    ultimoPesoData: ultimoPeso?.data ?? null,
  };
}

/**
 * Anti-spam do aviso "aluno registrou" ao personal: no máximo 1 por dia
 * por aluno (diário novo ou primeiro check do dia disparam; o resto não).
 */
export function podeAvisarRegistroHoje(
  ultimoAvisoISO: string | null,
  hojeISO: string,
): boolean {
  return !ultimoAvisoISO || ultimoAvisoISO.slice(0, 10) < hojeISO;
}

/**
 * Anti-spam do lembrete de retorno ao aluno que sumiu: no máximo 1 a
 * cada 3 dias, mesmo com o professor clicando de novo.
 */
export const DIAS_ENTRE_LEMBRETES = 3;
export function podeEnviarLembrete(
  ultimoLembreteISO: string | null,
  hojeISO: string,
): boolean {
  if (!ultimoLembreteISO) return true;
  return diasEntre(ultimoLembreteISO.slice(0, 10), hojeISO) >= DIAS_ENTRE_LEMBRETES;
}

/** Check bateu o alvo? Sem alvo, feito basta; com alvo e valor, compara. */
export function checkBateuAlvo(
  feito: boolean,
  valor: string | number | null | undefined,
  alvo: string | number | null | undefined,
): boolean {
  if (!feito) return false;
  if (alvo === null || alvo === undefined) return true;
  if (valor === null || valor === undefined) return true; // marcou feito
  return Number(valor) >= Number(alvo);
}
