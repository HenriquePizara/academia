// Fase E (WebDiet — operação de academia): regras puras, sem banco.
// Frequência/check-in, turmas e horários com capacidade, lista de
// presença por aula, progressão de cargas com recorde pessoal (PR) e
// ranking/gamificação leve (pontos derivados, opt-in). Queries em
// operacao-queries.ts. Mensalidade recorrente NÃO entra (Mercado Pago
// fora por decisão atual); inadimplência já está na Fase D.
import { diasEntre } from './adesao';
import { numeroNaFaixa, parseData, parseHorario, textoLimpo } from './prescricao';

export const DIA_SEMANA_LABEL = [
  'Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado',
] as const;

export const CHECKIN_ORIGENS = ['ALUNO', 'RECEPCAO', 'TURMA'] as const;
export const MATRICULA_STATUS = ['ATIVA', 'ESPERA', 'CANCELADA'] as const;
export type MatriculaStatus = (typeof MATRICULA_STATUS)[number];

/** Pontos da gamificação leve (derivados, nunca gravados). */
export const PONTOS = {
  checkin: 10,
  presencaTurma: 10,
  treinoDiario: 5,
  checkMeta: 5,
  registroCarga: 2,
  novoPr: 15,
} as const;

const DIA_MS = 86_400_000;
const paraMs = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).getTime();
const isoDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Data válida não futura (check-in/presença/carga não são do futuro). */
export function validarDataOperacao(
  v: unknown, hojeISO: string, rotulo = 'Data',
): string {
  const data = v ? parseData(v) : hojeISO;
  if (!data) throw new Error(`${rotulo} inválida`);
  if (data > hojeISO) throw new Error(`${rotulo} não pode ser futura`);
  if (diasEntre(data, hojeISO) > 366) {
    throw new Error(`${rotulo} muito antiga (máximo 366 dias atrás)`);
  }
  return data;
}

export interface TurmaValidada {
  nome: string; modalidade: string | null; descricao: string | null;
  capacidade: number; ativo: boolean;
}

export function validarTurma(d: Record<string, unknown>): TurmaValidada {
  const nome = textoLimpo(d.nome, 160);
  if (!nome || nome.length < 2) throw new Error('Nome da turma é obrigatório');
  const capacidade = d.capacidade === undefined || d.capacidade === ''
    ? 20 : numeroNaFaixa(d.capacidade, 1, 500);
  if (capacidade === null || !Number.isInteger(capacidade)) {
    throw new Error('Capacidade deve ser um número inteiro entre 1 e 500');
  }
  return {
    nome,
    modalidade: textoLimpo(d.modalidade, 80),
    descricao: textoLimpo(d.descricao, 2000),
    capacidade,
    ativo: d.ativo !== false,
  };
}

export interface HorarioValidado {
  diaSemana: number; horaInicio: string; horaFim: string | null;
}

export function validarHorarioTurma(d: Record<string, unknown>): HorarioValidado {
  const dia = numeroNaFaixa(d.diaSemana, 0, 6);
  if (dia === null || !Number.isInteger(dia)) {
    throw new Error('Dia da semana inválido (0=domingo a 6=sábado)');
  }
  const horaInicio = parseHorario(d.horaInicio);
  if (!horaInicio) throw new Error('Hora de início inválida (use HH:MM)');
  const horaFim = d.horaFim ? parseHorario(d.horaFim) : null;
  if (d.horaFim && !horaFim) throw new Error('Hora de fim inválida (use HH:MM)');
  if (horaFim && horaFim <= horaInicio) {
    throw new Error('Hora de fim deve ser depois da hora de início');
  }
  return { diaSemana: dia, horaInicio, horaFim };
}

/**
 * Status da matrícula dada a lotação: ativa se há vaga, espera se a
 * turma lotou. Reativar/cancelar é decisão explícita nas queries.
 */
export function statusMatriculaPorCapacidade(
  matriculasAtivas: number, capacidade: number,
): MatriculaStatus {
  return matriculasAtivas < capacidade ? 'ATIVA' : 'ESPERA';
}

export interface CargaValidada {
  data: string; cargaKg: number; repeticoes: number | null;
  series: number | null; observacao: string | null;
}

export function validarCarga(
  d: Record<string, unknown>, hojeISO: string,
): CargaValidada {
  const cargaKg = numeroNaFaixa(d.cargaKg ?? d.carga, 0, 1000);
  if (cargaKg === null) throw new Error('Carga inválida (0 a 1000 kg)');
  const inteiro = (v: unknown, rotulo: string, max: number) => {
    if (v === undefined || v === null || v === '') return null;
    const n = numeroNaFaixa(v, 1, max);
    if (n === null || !Number.isInteger(n)) {
      throw new Error(`${rotulo} deve ser inteiro entre 1 e ${max}`);
    }
    return n;
  };
  return {
    data: validarDataOperacao(d.data, hojeISO, 'Data da carga'),
    cargaKg,
    repeticoes: inteiro(d.repeticoes, 'Repetições', 500),
    series: inteiro(d.series, 'Séries', 50),
    observacao: textoLimpo(d.observacao, 1000),
  };
}

export interface RegistroCarga {
  data: string; cargaKg: string | number;
  repeticoes?: number | null; series?: number | null;
}

/** Volume simples do registro: carga × repetições (× séries se houver). */
export function volumeCarga(r: RegistroCarga): number {
  const carga = Number(r.cargaKg) || 0;
  return carga * (r.repeticoes ?? 1) * (r.series ?? 1);
}

/**
 * PR (recorde pessoal) e evolução de um exercício a partir dos
 * registros em qualquer ordem. PR = maior carga; desempate por maior
 * volume e depois data mais recente. `novosPrs` conta quantas vezes o
 * recorde foi batido na linha do tempo (o primeiro registro conta).
 */
export function resumirProgressao(registros: RegistroCarga[]) {
  const ordenados = [...registros].sort(
    (a, b) => a.data.localeCompare(b.data),
  );
  let pr: (RegistroCarga & { volume: number }) | null = null;
  let novosPrs = 0;
  for (const r of ordenados) {
    const carga = Number(r.cargaKg) || 0;
    if (!pr || carga > Number(pr.cargaKg)) {
      novosPrs++;
      pr = { ...r, volume: volumeCarga(r) };
    } else if (carga === Number(pr.cargaKg) && volumeCarga(r) >= pr.volume) {
      pr = { ...r, volume: volumeCarga(r) };
    }
  }
  const ultimo = ordenados[ordenados.length - 1] ?? null;
  const primeiro = ordenados[0] ?? null;
  return {
    totalRegistros: ordenados.length,
    pr: pr ? {
      cargaKg: Number(pr.cargaKg), repeticoes: pr.repeticoes ?? null,
      series: pr.series ?? null, data: pr.data, volume: pr.volume,
    } : null,
    ultimo: ultimo ? {
      cargaKg: Number(ultimo.cargaKg), repeticoes: ultimo.repeticoes ?? null,
      series: ultimo.series ?? null, data: ultimo.data,
    } : null,
    // Evolução da carga: último − primeiro (kg), null sem 2 registros.
    evolucaoKg: ordenados.length >= 2 && primeiro && ultimo
      ? Math.round((Number(ultimo.cargaKg) - Number(primeiro.cargaKg)) * 100) / 100
      : null,
    novosPrs,
    serie: ordenados.map((r) => ({
      data: r.data, cargaKg: Number(r.cargaKg),
      repeticoes: r.repeticoes ?? null, volume: volumeCarga(r),
    })),
  };
}

/** É PR novo? (carga estritamente maior que o recorde anterior). */
export function ehNovoPr(cargaKg: number, prAnteriorKg: number | null): boolean {
  return prAnteriorKg === null || cargaKg > prAnteriorKg;
}

/**
 * Frequência a partir das datas de check-in: semana atual (seg–dom
 * até hoje), últimos 7/30 dias, mês atual, total e última presença.
 * Datas duplicadas contam uma vez (1 check-in por dia).
 */
export function resumirFrequencia(datas: string[], hojeISO: string) {
  const unicas = [...new Set(datas.map((d) => d.slice(0, 10)))]
    .filter((d) => d <= hojeISO).sort();
  const corte7 = isoDe(paraMs(hojeISO) - 6 * DIA_MS);
  const corte30 = isoDe(paraMs(hojeISO) - 29 * DIA_MS);
  const mesAtual = hojeISO.slice(0, 7);
  // Segunda-feira da semana atual (getUTCDay: 0=domingo).
  const diaSemana = new Date(`${hojeISO}T12:00:00Z`).getUTCDay();
  const desdeSegunda = (diaSemana + 6) % 7;
  const inicioSemana = isoDe(paraMs(hojeISO) - desdeSegunda * DIA_MS);
  const ultima = unicas[unicas.length - 1] ?? null;
  return {
    total: unicas.length,
    hoje: unicas.includes(hojeISO),
    semanaAtual: unicas.filter((d) => d >= inicioSemana).length,
    ultimos7d: unicas.filter((d) => d >= corte7).length,
    ultimos30d: unicas.filter((d) => d >= corte30).length,
    mesAtual: unicas.filter((d) => d.startsWith(mesAtual)).length,
    ultimaPresenca: ultima,
    diasSemVir: ultima ? diasEntre(ultima, hojeISO) : null,
    historico: [...unicas].reverse().slice(0, 60),
  };
}

export interface PontosInput {
  checkins: number; presencasTurma: number; treinosDiario: number;
  checksMeta: number; registrosCarga: number; novosPrs: number;
}

/** Pontos do período com o detalhamento (transparência p/ o aluno). */
export function calcularPontos(i: PontosInput) {
  const detalhe = {
    checkins: i.checkins * PONTOS.checkin,
    presencasTurma: i.presencasTurma * PONTOS.presencaTurma,
    treinosDiario: i.treinosDiario * PONTOS.treinoDiario,
    checksMeta: i.checksMeta * PONTOS.checkMeta,
    registrosCarga: i.registrosCarga * PONTOS.registroCarga,
    novosPrs: i.novosPrs * PONTOS.novoPr,
  };
  return {
    total: Object.values(detalhe).reduce((s, v) => s + v, 0),
    detalhe,
    contagens: { ...i },
  };
}

/** Ranking ordenado (pontos desc, nome asc) com posição (empate divide). */
export function montarRanking<T extends { nome: string; pontos: number }>(
  itens: T[],
): (T & { posicao: number })[] {
  const ordenados = [...itens].sort(
    (a, b) => b.pontos - a.pontos || a.nome.localeCompare(b.nome, 'pt-BR'),
  );
  let posicao = 0;
  let pontosAnterior: number | null = null;
  return ordenados.map((item, idx) => {
    if (item.pontos !== pontosAnterior) {
      posicao = idx + 1;
      pontosAnterior = item.pontos;
    }
    return { ...item, posicao };
  });
}

/** Estatísticas de operação do tenant a partir de listas filtradas. */
export function agregarOperacao(input: {
  checkinDatas: string[];
  alunosComCheckin30d: number;
  turmasAtivas: number;
  matriculasAtivas: number;
  matriculasEspera: number;
  presencas30d: number;
  faltas30d: number;
  registrosCarga30d: number;
  hojeISO: string;
}) {
  const { hojeISO } = input;
  const corte7 = isoDe(paraMs(hojeISO) - 6 * DIA_MS);
  const corte30 = isoDe(paraMs(hojeISO) - 29 * DIA_MS);
  const datas = input.checkinDatas.map((d) => d.slice(0, 10));
  const totalPresenca = input.presencas30d + input.faltas30d;
  // Série: check-ins por semana, últimas 8 semanas.
  const semanas: { rotulo: string; checkins: number }[] = [];
  for (let i = 7; i >= 0; i--) {
    const fim = isoDe(paraMs(hojeISO) - i * 7 * DIA_MS);
    const inicio = isoDe(paraMs(fim) - 6 * DIA_MS);
    semanas.push({
      rotulo: inicio.slice(5).split('-').reverse().join('/'),
      checkins: datas.filter((d) => d >= inicio && d <= fim).length,
    });
  }
  return {
    hoje: hojeISO,
    checkinsHoje: datas.filter((d) => d === hojeISO).length,
    checkins7d: datas.filter((d) => d >= corte7 && d <= hojeISO).length,
    checkins30d: datas.filter((d) => d >= corte30 && d <= hojeISO).length,
    alunosComCheckin30d: input.alunosComCheckin30d,
    turmasAtivas: input.turmasAtivas,
    matriculasAtivas: input.matriculasAtivas,
    matriculasEspera: input.matriculasEspera,
    presencas30d: input.presencas30d,
    faltas30d: input.faltas30d,
    percentualPresenca30d: totalPresenca
      ? Math.round((input.presencas30d / totalPresenca) * 100) : null,
    registrosCarga30d: input.registrosCarga30d,
    serieCheckinsSemanal: semanas,
  };
}
