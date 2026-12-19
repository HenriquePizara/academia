// Fase E (WebDiet — operação de academia): acesso ao banco.
// Check-in/frequência, turmas/horários/capacidade, matrícula com
// espera, presença por aula (presente também gera o check-in do dia),
// progressão de cargas/PR e ranking opt-in com pontos derivados dos
// últimos 30 dias. Toda query filtra por academiaId; treinador só mexe
// em cliente visível no CRM (clienteVisivel) e aluno só no próprio
// cadastro (resolvido pelo login nas APIs, nunca por id do corpo).
import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import { textoLimpo } from './prescricao';
import {
  DIA_SEMANA_LABEL, agregarOperacao, calcularPontos, ehNovoPr,
  montarRanking, resumirFrequencia, resumirProgressao,
  statusMatriculaPorCapacidade, validarCarga, validarDataOperacao,
  validarHorarioTurma, validarTurma,
} from './operacao';

export type OperacaoUser = PrescricaoUser & { nome?: string };
type Dados = Record<string, unknown>;

const hoje = () => new Date().toISOString().slice(0, 10);
const corteDias = (dias: number) => {
  const d = new Date(`${hoje()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

function exigirTreinador(user: OperacaoUser) {
  if (user.role === 'aluno') throw new Error('Acesso restrito a treinadores');
}

/** Clientes visíveis ao treinador (admin = tenant; personal = regra CRM). */
async function clientesVisiveis(user: OperacaoUser) {
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  return db.select({
    id: schema.clientes.id, nome: schema.clientes.nome,
    etapa: schema.clientes.etapa, rankingOptin: schema.clientes.rankingOptin,
    userId: schema.clientes.userId,
  }).from(schema.clientes).where(and(...condicoes))
    .orderBy(asc(schema.clientes.nome)).limit(500);
}

// ------------------------------------------------------------ check-in
/**
 * Registra o check-in do dia (idempotente: 1 por cliente/dia).
 * Treinador marca cliente visível; aluno marca a si mesmo (a API do
 * aluno resolve o cliente pelo login e passa origem ALUNO).
 */
export async function registrarCheckin(
  user: OperacaoUser, clienteId: string, d: Dados = {},
  origem: 'ALUNO' | 'RECEPCAO' | 'TURMA' = 'RECEPCAO',
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const data = validarDataOperacao(d.data, hoje(), 'Data do check-in');
  const [row] = await db.insert(schema.checkins).values({
    academiaId: user.academiaId, clienteId, autorId: user.id, data,
    origem, observacao: textoLimpo(d.observacao, 500),
  }).onConflictDoNothing().returning();
  if (row) return { checkin: row, jaExistia: false };
  const [existente] = await db.select().from(schema.checkins).where(and(
    eq(schema.checkins.academiaId, user.academiaId),
    eq(schema.checkins.clienteId, clienteId),
    eq(schema.checkins.data, data),
  )).limit(1);
  return existente ? { checkin: existente, jaExistia: true } : null;
}

export async function removerCheckin(
  user: OperacaoUser, clienteId: string, dataBruta: unknown,
) {
  exigirTreinador(user);
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return false;
  const data = validarDataOperacao(dataBruta, hoje(), 'Data do check-in');
  const removidos = await db.delete(schema.checkins).where(and(
    eq(schema.checkins.academiaId, user.academiaId),
    eq(schema.checkins.clienteId, clienteId),
    eq(schema.checkins.data, data),
  )).returning({ id: schema.checkins.id });
  return removidos.length > 0;
}

/** Frequência + histórico de check-ins de um cliente visível. */
export async function frequenciaCliente(user: OperacaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const rows = await db.select().from(schema.checkins).where(and(
    eq(schema.checkins.academiaId, user.academiaId),
    eq(schema.checkins.clienteId, clienteId),
  )).orderBy(desc(schema.checkins.data)).limit(180);
  return {
    cliente: { id: cliente.id, nome: cliente.nome },
    frequencia: resumirFrequencia(rows.map((r) => r.data), hoje()),
    checkins: rows,
  };
}

// ------------------------------------------------------------ turmas
async function turmaDoTenant(user: OperacaoUser, turmaId: string) {
  const [row] = await db.select().from(schema.turmas).where(and(
    eq(schema.turmas.id, turmaId),
    eq(schema.turmas.academiaId, user.academiaId),
  )).limit(1);
  return row ?? null;
}

/** Turmas do tenant com horários, lotação e vagas (capacidade). */
export async function listarTurmas(user: OperacaoUser, somenteAtivas = false) {
  const turmasRows = await db.select().from(schema.turmas)
    .where(somenteAtivas
      ? and(eq(schema.turmas.academiaId, user.academiaId), eq(schema.turmas.ativo, true))
      : eq(schema.turmas.academiaId, user.academiaId))
    .orderBy(desc(schema.turmas.ativo), asc(schema.turmas.nome)).limit(200);
  if (!turmasRows.length) return [];
  const ids = turmasRows.map((t) => t.id);
  const [horarios, matriculas, instrutores] = await Promise.all([
    db.select().from(schema.turmaHorarios).where(and(
      eq(schema.turmaHorarios.academiaId, user.academiaId),
      inArray(schema.turmaHorarios.turmaId, ids),
    )).orderBy(asc(schema.turmaHorarios.diaSemana), asc(schema.turmaHorarios.horaInicio)),
    db.select().from(schema.turmaMatriculas).where(and(
      eq(schema.turmaMatriculas.academiaId, user.academiaId),
      inArray(schema.turmaMatriculas.turmaId, ids),
    )),
    db.select({ id: schema.users.id, nome: schema.users.nome })
      .from(schema.users).where(eq(schema.users.academiaId, user.academiaId)),
  ]);
  const nomeInstrutor = new Map(instrutores.map((u) => [u.id, u.nome]));
  return turmasRows.map((t) => {
    const minhas = matriculas.filter((m) => m.turmaId === t.id);
    const ativas = minhas.filter((m) => m.status === 'ATIVA').length;
    return {
      ...t,
      instrutorNome: t.instrutorId ? nomeInstrutor.get(t.instrutorId) ?? null : null,
      horarios: horarios.filter((h) => h.turmaId === t.id).map((h) => ({
        ...h, diaSemanaLabel: DIA_SEMANA_LABEL[h.diaSemana] ?? String(h.diaSemana),
      })),
      matriculasAtivas: ativas,
      matriculasEspera: minhas.filter((m) => m.status === 'ESPERA').length,
      vagas: Math.max(0, t.capacidade - ativas),
      lotada: ativas >= t.capacidade,
    };
  });
}

export async function criarTurma(user: OperacaoUser, d: Dados) {
  exigirTreinador(user);
  const v = validarTurma(d);
  let instrutorId: string | null = null;
  if (typeof d.instrutorId === 'string' && d.instrutorId) {
    const [instrutor] = await db.select({ id: schema.users.id })
      .from(schema.users).where(and(
        eq(schema.users.id, d.instrutorId),
        eq(schema.users.academiaId, user.academiaId),
        or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin')),
      )).limit(1);
    if (!instrutor) throw new Error('Instrutor não encontrado nesta academia');
    instrutorId = instrutor.id;
  }
  const [row] = await db.insert(schema.turmas).values({
    academiaId: user.academiaId, instrutorId, ...v,
  }).returning();
  return row;
}

export async function atualizarTurma(
  user: OperacaoUser, turmaId: string, d: Dados,
) {
  exigirTreinador(user);
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return null;
  const v = validarTurma({
    nome: d.nome ?? turma.nome,
    modalidade: d.modalidade ?? turma.modalidade,
    descricao: d.descricao ?? turma.descricao,
    capacidade: d.capacidade ?? turma.capacidade,
    ativo: d.ativo ?? turma.ativo,
  });
  const [row] = await db.update(schema.turmas).set({
    ...v, updatedAt: new Date(),
  }).where(and(
    eq(schema.turmas.id, turmaId),
    eq(schema.turmas.academiaId, user.academiaId),
  )).returning();
  // Capacidade aumentou: promove espera (mais antigos primeiro).
  if (row && v.capacidade > turma.capacidade) {
    await promoverEspera(user, turmaId);
  }
  return row ?? null;
}

export async function adicionarHorarioTurma(
  user: OperacaoUser, turmaId: string, d: Dados,
) {
  exigirTreinador(user);
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return null;
  const v = validarHorarioTurma(d);
  const [row] = await db.insert(schema.turmaHorarios).values({
    academiaId: user.academiaId, turmaId, ...v,
  }).onConflictDoNothing().returning();
  if (!row) throw new Error('Já existe horário nesta turma neste dia e hora');
  return row;
}

export async function removerHorarioTurma(user: OperacaoUser, horarioId: string) {
  exigirTreinador(user);
  const removidos = await db.delete(schema.turmaHorarios).where(and(
    eq(schema.turmaHorarios.id, horarioId),
    eq(schema.turmaHorarios.academiaId, user.academiaId),
  )).returning({ id: schema.turmaHorarios.id });
  return removidos.length > 0;
}

/** Promove matrículas em espera enquanto houver vaga. */
async function promoverEspera(user: OperacaoUser, turmaId: string) {
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return 0;
  const matriculas = await db.select().from(schema.turmaMatriculas).where(and(
    eq(schema.turmaMatriculas.academiaId, user.academiaId),
    eq(schema.turmaMatriculas.turmaId, turmaId),
  )).orderBy(asc(schema.turmaMatriculas.createdAt));
  let ativas = matriculas.filter((m) => m.status === 'ATIVA').length;
  let promovidas = 0;
  for (const m of matriculas.filter((x) => x.status === 'ESPERA')) {
    if (ativas >= turma.capacidade) break;
    await db.update(schema.turmaMatriculas)
      .set({ status: 'ATIVA', updatedAt: new Date() })
      .where(eq(schema.turmaMatriculas.id, m.id));
    ativas++; promovidas++;
  }
  return promovidas;
}

/**
 * Matricula cliente visível na turma: ATIVA se há vaga, ESPERA se
 * lotou. Re-matricular quem cancelou reativa pela mesma regra.
 */
export async function matricularCliente(
  user: OperacaoUser, turmaId: string, clienteId: string,
) {
  exigirTreinador(user);
  const [turma, cliente] = await Promise.all([
    turmaDoTenant(user, turmaId), clienteVisivel(user, clienteId),
  ]);
  if (!turma || !cliente) return null;
  if (!turma.ativo) throw new Error('Turma inativa não aceita matrícula');
  const matriculas = await db.select().from(schema.turmaMatriculas).where(and(
    eq(schema.turmaMatriculas.academiaId, user.academiaId),
    eq(schema.turmaMatriculas.turmaId, turmaId),
  ));
  const existente = matriculas.find((m) => m.clienteId === clienteId);
  if (existente && existente.status !== 'CANCELADA') {
    return { matricula: existente, jaExistia: true };
  }
  const ativas = matriculas.filter((m) => m.status === 'ATIVA').length;
  const status = statusMatriculaPorCapacidade(ativas, turma.capacidade);
  if (existente) {
    const [row] = await db.update(schema.turmaMatriculas)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.turmaMatriculas.id, existente.id)).returning();
    return { matricula: row, jaExistia: false };
  }
  const [row] = await db.insert(schema.turmaMatriculas).values({
    academiaId: user.academiaId, turmaId, clienteId, status,
  }).returning();
  return { matricula: row, jaExistia: false };
}

export async function cancelarMatricula(
  user: OperacaoUser, turmaId: string, clienteId: string,
) {
  exigirTreinador(user);
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return null;
  const [row] = await db.update(schema.turmaMatriculas)
    .set({ status: 'CANCELADA', updatedAt: new Date() })
    .where(and(
      eq(schema.turmaMatriculas.academiaId, user.academiaId),
      eq(schema.turmaMatriculas.turmaId, turmaId),
      eq(schema.turmaMatriculas.clienteId, clienteId),
    )).returning();
  if (!row) return null;
  const promovidas = await promoverEspera(user, turmaId);
  return { matricula: row, promovidas };
}

/** Matrículas de uma turma com nome do cliente (lista da turma). */
export async function matriculasDaTurma(user: OperacaoUser, turmaId: string) {
  exigirTreinador(user);
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return null;
  const rows = await db.select({
    id: schema.turmaMatriculas.id, clienteId: schema.turmaMatriculas.clienteId,
    status: schema.turmaMatriculas.status,
    createdAt: schema.turmaMatriculas.createdAt,
    clienteNome: schema.clientes.nome,
  }).from(schema.turmaMatriculas)
    .innerJoin(schema.clientes, eq(schema.clientes.id, schema.turmaMatriculas.clienteId))
    .where(and(
      eq(schema.turmaMatriculas.academiaId, user.academiaId),
      eq(schema.turmaMatriculas.turmaId, turmaId),
      eq(schema.clientes.academiaId, user.academiaId),
    )).orderBy(asc(schema.turmaMatriculas.createdAt));
  return { turma, matriculas: rows };
}

/**
 * Lista de presença de uma aula (turma + data): matriculados ativos
 * com presente/falta/sem marcação. Marcar presença também gera o
 * check-in do dia do aluno (origem TURMA).
 */
export async function listaPresenca(
  user: OperacaoUser, turmaId: string, dataBruta: unknown,
) {
  exigirTreinador(user);
  const turma = await turmaDoTenant(user, turmaId);
  if (!turma) return null;
  const data = validarDataOperacao(dataBruta, hoje(), 'Data da aula');
  const [matriculados, presencas] = await Promise.all([
    db.select({
      clienteId: schema.turmaMatriculas.clienteId,
      clienteNome: schema.clientes.nome,
    }).from(schema.turmaMatriculas)
      .innerJoin(schema.clientes, eq(schema.clientes.id, schema.turmaMatriculas.clienteId))
      .where(and(
        eq(schema.turmaMatriculas.academiaId, user.academiaId),
        eq(schema.turmaMatriculas.turmaId, turmaId),
        eq(schema.turmaMatriculas.status, 'ATIVA'),
        eq(schema.clientes.academiaId, user.academiaId),
      )).orderBy(asc(schema.clientes.nome)),
    db.select().from(schema.turmaPresencas).where(and(
      eq(schema.turmaPresencas.academiaId, user.academiaId),
      eq(schema.turmaPresencas.turmaId, turmaId),
      eq(schema.turmaPresencas.data, data),
    )),
  ]);
  const porCliente = new Map(presencas.map((p) => [p.clienteId, p.presente]));
  const lista = matriculados.map((m) => ({
    ...m, presente: porCliente.has(m.clienteId) ? porCliente.get(m.clienteId)! : null,
  }));
  return {
    turma: { id: turma.id, nome: turma.nome, capacidade: turma.capacidade },
    data, lista,
    presentes: lista.filter((l) => l.presente === true).length,
    faltas: lista.filter((l) => l.presente === false).length,
    semMarcacao: lista.filter((l) => l.presente === null).length,
  };
}

export async function marcarPresenca(
  user: OperacaoUser, turmaId: string, clienteId: string,
  dataBruta: unknown, presente: boolean,
) {
  exigirTreinador(user);
  const [turma, cliente] = await Promise.all([
    turmaDoTenant(user, turmaId), clienteVisivel(user, clienteId),
  ]);
  if (!turma || !cliente) return null;
  const data = validarDataOperacao(dataBruta, hoje(), 'Data da aula');
  const [matricula] = await db.select().from(schema.turmaMatriculas).where(and(
    eq(schema.turmaMatriculas.academiaId, user.academiaId),
    eq(schema.turmaMatriculas.turmaId, turmaId),
    eq(schema.turmaMatriculas.clienteId, clienteId),
    eq(schema.turmaMatriculas.status, 'ATIVA'),
  )).limit(1);
  if (!matricula) throw new Error('Aluno não está matriculado ativo nesta turma');
  const [row] = await db.insert(schema.turmaPresencas).values({
    academiaId: user.academiaId, turmaId, clienteId,
    autorId: user.id, data, presente,
  }).onConflictDoUpdate({
    target: [
      schema.turmaPresencas.turmaId, schema.turmaPresencas.clienteId,
      schema.turmaPresencas.data,
    ],
    set: { presente, autorId: user.id, updatedAt: new Date() },
  }).returning();
  if (presente) {
    await registrarCheckin(user, clienteId, { data }, 'TURMA');
  }
  return row;
}

// ------------------------------------------------- progressão de cargas
async function exercicioDoTenant(user: OperacaoUser, exercicioId: string) {
  const [row] = await db.select().from(schema.exercicios).where(and(
    eq(schema.exercicios.id, exercicioId),
    eq(schema.exercicios.academiaId, user.academiaId),
  )).limit(1);
  return row ?? null;
}

/**
 * Registra carga/repetições de um exercício na execução do aluno e
 * diz se bateu o PR anterior. Treinador registra p/ cliente visível;
 * aluno registra a si mesmo (API resolve o cliente pelo login).
 */
export async function registrarCarga(
  user: OperacaoUser, clienteId: string, exercicioId: string, d: Dados,
) {
  const [cliente, exercicio] = await Promise.all([
    clienteVisivel(user, clienteId), exercicioDoTenant(user, exercicioId),
  ]);
  if (!cliente || !exercicio) return null;
  const v = validarCarga(d, hoje());
  const anteriores = await db.select({
    data: schema.execucaoExercicios.data,
    cargaKg: schema.execucaoExercicios.cargaKg,
    repeticoes: schema.execucaoExercicios.repeticoes,
    series: schema.execucaoExercicios.series,
  }).from(schema.execucaoExercicios).where(and(
    eq(schema.execucaoExercicios.academiaId, user.academiaId),
    eq(schema.execucaoExercicios.clienteId, clienteId),
    eq(schema.execucaoExercicios.exercicioId, exercicioId),
  ));
  const prAnterior = resumirProgressao(anteriores).pr?.cargaKg ?? null;
  const [row] = await db.insert(schema.execucaoExercicios).values({
    academiaId: user.academiaId, clienteId, exercicioId, autorId: user.id,
    data: v.data, cargaKg: String(v.cargaKg),
    repeticoes: v.repeticoes, series: v.series, observacao: v.observacao,
  }).returning();
  return {
    registro: row, exercicioNome: exercicio.nome,
    novoPr: ehNovoPr(v.cargaKg, prAnterior), prAnteriorKg: prAnterior,
  };
}

/** Progressão por exercício do cliente: PR, último, evolução e série. */
export async function progressaoCliente(user: OperacaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const rows = await db.select({
    id: schema.execucaoExercicios.id,
    exercicioId: schema.execucaoExercicios.exercicioId,
    exercicioNome: schema.exercicios.nome,
    grupoMuscular: schema.exercicios.grupoMuscular,
    data: schema.execucaoExercicios.data,
    cargaKg: schema.execucaoExercicios.cargaKg,
    repeticoes: schema.execucaoExercicios.repeticoes,
    series: schema.execucaoExercicios.series,
    observacao: schema.execucaoExercicios.observacao,
  }).from(schema.execucaoExercicios)
    .innerJoin(schema.exercicios, eq(schema.exercicios.id, schema.execucaoExercicios.exercicioId))
    .where(and(
      eq(schema.execucaoExercicios.academiaId, user.academiaId),
      eq(schema.execucaoExercicios.clienteId, clienteId),
      eq(schema.exercicios.academiaId, user.academiaId),
    )).orderBy(asc(schema.execucaoExercicios.data)).limit(1000);
  const porExercicio = new Map<string, typeof rows>();
  for (const r of rows) {
    const lista = porExercicio.get(r.exercicioId) ?? [];
    lista.push(r);
    porExercicio.set(r.exercicioId, lista);
  }
  const exercicios = [...porExercicio.entries()].map(([exercicioId, regs]) => ({
    exercicioId,
    exercicioNome: regs[0].exercicioNome,
    grupoMuscular: regs[0].grupoMuscular,
    ...resumirProgressao(regs),
    registros: [...regs].reverse().slice(0, 30),
  })).sort((a, b) => a.exercicioNome.localeCompare(b.exercicioNome, 'pt-BR'));
  return {
    cliente: { id: cliente.id, nome: cliente.nome },
    exercicios,
    totalRegistros: rows.length,
    totalPrs: exercicios.filter((e) => e.pr).length,
  };
}

// ------------------------------------------------- ranking / gamificação
/**
 * Pontos dos últimos 30 dias por cliente (derivados): check-ins,
 * presenças em turma, treino no diário, checks de meta, registros de
 * carga e PRs novos no período. Ranking só lista quem deu opt-in;
 * os pontos do próprio aluno aparecem mesmo fora do ranking.
 */
async function pontosPorCliente(user: OperacaoUser, clienteIds: string[]) {
  const inicio = corteDias(29);
  const fim = hoje();
  const vazio = () => ({
    checkins: 0, presencasTurma: 0, treinosDiario: 0,
    checksMeta: 0, registrosCarga: 0, novosPrs: 0,
  });
  const mapa = new Map(clienteIds.map((id) => [id, vazio()]));
  if (!clienteIds.length) return mapa;
  const noPeriodo = (t: { academiaId: any; clienteId: any; data: any }) => and(
    eq(t.academiaId, user.academiaId),
    inArray(t.clienteId, clienteIds),
    gte(t.data, inicio), lte(t.data, fim),
  );
  const [checkinsRows, presencasRows, diarioRows, checksRows, cargasRows] =
    await Promise.all([
      db.select({ clienteId: schema.checkins.clienteId })
        .from(schema.checkins).where(noPeriodo(schema.checkins)),
      db.select({ clienteId: schema.turmaPresencas.clienteId })
        .from(schema.turmaPresencas)
        .where(and(noPeriodo(schema.turmaPresencas),
          eq(schema.turmaPresencas.presente, true))),
      db.select({ clienteId: schema.diarioRegistros.clienteId })
        .from(schema.diarioRegistros)
        .where(and(noPeriodo(schema.diarioRegistros),
          eq(schema.diarioRegistros.treinoFeito, true))),
      db.select({ clienteId: schema.metaChecks.clienteId })
        .from(schema.metaChecks)
        .where(and(noPeriodo(schema.metaChecks),
          eq(schema.metaChecks.feito, true))),
      // Cargas: histórico completo p/ saber quais PRs nasceram no período.
      db.select({
        clienteId: schema.execucaoExercicios.clienteId,
        exercicioId: schema.execucaoExercicios.exercicioId,
        data: schema.execucaoExercicios.data,
        cargaKg: schema.execucaoExercicios.cargaKg,
        repeticoes: schema.execucaoExercicios.repeticoes,
        series: schema.execucaoExercicios.series,
      }).from(schema.execucaoExercicios).where(and(
        eq(schema.execucaoExercicios.academiaId, user.academiaId),
        inArray(schema.execucaoExercicios.clienteId, clienteIds),
      )).orderBy(asc(schema.execucaoExercicios.data)),
    ]);
  const somar = (rows: { clienteId: string }[], campo: keyof ReturnType<typeof vazio>) => {
    for (const r of rows) {
      const item = mapa.get(r.clienteId);
      if (item) item[campo]++;
    }
  };
  somar(checkinsRows, 'checkins');
  somar(presencasRows, 'presencasTurma');
  somar(diarioRows, 'treinosDiario');
  somar(checksRows, 'checksMeta');
  const cargasPeriodo = cargasRows.filter((c) => c.data >= inicio && c.data <= fim);
  somar(cargasPeriodo, 'registrosCarga');
  // PR novo no período: recorde batido com data dentro da janela.
  const porClienteExercicio = new Map<string, typeof cargasRows>();
  for (const c of cargasRows) {
    const chave = `${c.clienteId}:${c.exercicioId}`;
    const lista = porClienteExercicio.get(chave) ?? [];
    lista.push(c);
    porClienteExercicio.set(chave, lista);
  }
  for (const [chave, regs] of porClienteExercicio) {
    const clienteId = chave.split(':')[0];
    const item = mapa.get(clienteId);
    if (!item) continue;
    let recorde: number | null = null;
    for (const r of regs) {
      const carga = Number(r.cargaKg) || 0;
      if (recorde === null || carga > recorde) {
        if (r.data >= inicio && r.data <= fim) item.novosPrs++;
        recorde = carga;
      }
    }
  }
  return mapa;
}

export async function rankingTenant(user: OperacaoUser) {
  const clientes = await clientesVisiveis(
    user.role === 'aluno' ? { ...user, role: 'admin' } : user,
  );
  // Aluno vê o ranking do tenant inteiro (só opt-ins, nome + pontos);
  // treinador vê os clientes visíveis a ele.
  const optins = clientes.filter((c) => c.rankingOptin);
  const pontos = await pontosPorCliente(user, optins.map((c) => c.id));
  const ranking = montarRanking(optins.map((c) => ({
    clienteId: c.id, nome: c.nome,
    pontos: calcularPontos(pontos.get(c.id)!).total,
  }))).slice(0, 50);
  return { periodoDias: 30, ranking, participantes: optins.length };
}

/** Pontos e opt-in do próprio cliente (aluno ou ficha do treinador). */
export async function pontosCliente(user: OperacaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const pontos = await pontosPorCliente(user, [clienteId]);
  return {
    cliente: { id: cliente.id, nome: cliente.nome },
    rankingOptin: cliente.rankingOptin,
    periodoDias: 30,
    ...calcularPontos(pontos.get(clienteId)!),
  };
}

export async function definirRankingOptin(
  user: OperacaoUser, clienteId: string, optin: boolean,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [row] = await db.update(schema.clientes)
    .set({ rankingOptin: optin, updatedAt: new Date() })
    .where(and(
      eq(schema.clientes.id, clienteId),
      eq(schema.clientes.academiaId, user.academiaId),
    )).returning({
      id: schema.clientes.id, nome: schema.clientes.nome,
      rankingOptin: schema.clientes.rankingOptin,
    });
  return row ?? null;
}

// ------------------------------------------------------------ painéis
/** Painel de operação do treinador: estatísticas + turmas + clientes. */
export async function painelOperacao(user: OperacaoUser) {
  exigirTreinador(user);
  const inicio30 = corteDias(29);
  const [clientes, turmasLista, checkinsRows, presencasRows, cargasRows, ranking] =
    await Promise.all([
      clientesVisiveis(user),
      listarTurmas(user),
      db.select({
        clienteId: schema.checkins.clienteId, data: schema.checkins.data,
      }).from(schema.checkins).where(and(
        eq(schema.checkins.academiaId, user.academiaId),
        gte(schema.checkins.data, corteDias(55)),
      )),
      db.select({ presente: schema.turmaPresencas.presente })
        .from(schema.turmaPresencas).where(and(
          eq(schema.turmaPresencas.academiaId, user.academiaId),
          gte(schema.turmaPresencas.data, inicio30),
        )),
      db.select({ id: schema.execucaoExercicios.id })
        .from(schema.execucaoExercicios).where(and(
          eq(schema.execucaoExercicios.academiaId, user.academiaId),
          gte(schema.execucaoExercicios.data, inicio30),
        )),
      rankingTenant(user),
    ]);
  const idsVisiveis = new Set(clientes.map((c) => c.id));
  const checkinsVisiveis = checkinsRows.filter((c) => idsVisiveis.has(c.clienteId));
  const estatisticas = agregarOperacao({
    checkinDatas: checkinsVisiveis.map((c) => c.data),
    alunosComCheckin30d: new Set(
      checkinsVisiveis.filter((c) => c.data >= inicio30).map((c) => c.clienteId),
    ).size,
    turmasAtivas: turmasLista.filter((t) => t.ativo).length,
    matriculasAtivas: turmasLista.reduce((s, t) => s + t.matriculasAtivas, 0),
    matriculasEspera: turmasLista.reduce((s, t) => s + t.matriculasEspera, 0),
    presencas30d: presencasRows.filter((p) => p.presente).length,
    faltas30d: presencasRows.filter((p) => !p.presente).length,
    registrosCarga30d: cargasRows.length,
    hojeISO: hoje(),
  });
  // Frequência resumida por cliente visível (p/ check-in rápido).
  const datasPorCliente = new Map<string, string[]>();
  for (const c of checkinsVisiveis) {
    const lista = datasPorCliente.get(c.clienteId) ?? [];
    lista.push(c.data);
    datasPorCliente.set(c.clienteId, lista);
  }
  const clientesFrequencia = clientes.map((c) => ({
    id: c.id, nome: c.nome, etapa: c.etapa, rankingOptin: c.rankingOptin,
    frequencia: resumirFrequencia(datasPorCliente.get(c.id) ?? [], hoje()),
  }));
  const exerciciosRows = await db.select({
    id: schema.exercicios.id, nome: schema.exercicios.nome,
    grupoMuscular: schema.exercicios.grupoMuscular,
  }).from(schema.exercicios)
    .where(eq(schema.exercicios.academiaId, user.academiaId))
    .orderBy(asc(schema.exercicios.nome)).limit(300);
  const instrutores = await db.select({
    id: schema.users.id, nome: schema.users.nome, role: schema.users.role,
  }).from(schema.users).where(and(
    eq(schema.users.academiaId, user.academiaId),
    eq(schema.users.ativo, true),
    or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin')),
  )).orderBy(asc(schema.users.nome));
  return {
    estatisticas, turmas: turmasLista, clientes: clientesFrequencia,
    exercicios: exerciciosRows, instrutores, ranking,
  };
}

/** Visão do aluno: frequência, turmas dele, cargas/PRs, pontos/ranking. */
export async function operacaoAluno(user: OperacaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [frequencia, progressao, pontos, ranking, turmasLista, minhasMatriculas] =
    await Promise.all([
      frequenciaCliente(user, clienteId),
      progressaoCliente(user, clienteId),
      pontosCliente(user, clienteId),
      rankingTenant(user),
      listarTurmas(user, true),
      db.select().from(schema.turmaMatriculas).where(and(
        eq(schema.turmaMatriculas.academiaId, user.academiaId),
        eq(schema.turmaMatriculas.clienteId, clienteId),
      )),
    ]);
  const statusPorTurma = new Map(minhasMatriculas.map((m) => [m.turmaId, m.status]));
  return {
    cliente: { id: cliente.id, nome: cliente.nome, rankingOptin: cliente.rankingOptin },
    frequencia: frequencia?.frequencia ?? null,
    checkins: frequencia?.checkins ?? [],
    turmas: turmasLista.map((t) => ({
      ...t, minhaMatricula: statusPorTurma.get(t.id) ?? null,
    })),
    progressao,
    pontos,
    ranking,
    exercicios: (await db.select({
      id: schema.exercicios.id, nome: schema.exercicios.nome,
      grupoMuscular: schema.exercicios.grupoMuscular,
    }).from(schema.exercicios)
      .where(eq(schema.exercicios.academiaId, user.academiaId))
      .orderBy(asc(schema.exercicios.nome)).limit(300)),
  };
}

/** Resumo de operação p/ a ficha única (frequência, turmas, PRs, pontos). */
export async function resumoOperacaoCliente(
  user: OperacaoUser, clienteId: string,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [frequencia, progressao, pontos, matriculas] = await Promise.all([
    frequenciaCliente(user, clienteId),
    progressaoCliente(user, clienteId),
    pontosCliente(user, clienteId),
    db.select({
      status: schema.turmaMatriculas.status, turmaNome: schema.turmas.nome,
      modalidade: schema.turmas.modalidade,
    }).from(schema.turmaMatriculas)
      .innerJoin(schema.turmas, eq(schema.turmas.id, schema.turmaMatriculas.turmaId))
      .where(and(
        eq(schema.turmaMatriculas.academiaId, user.academiaId),
        eq(schema.turmaMatriculas.clienteId, clienteId),
        eq(schema.turmas.academiaId, user.academiaId),
      )),
  ]);
  return {
    frequencia: frequencia?.frequencia ?? null,
    turmas: matriculas,
    prs: (progressao?.exercicios ?? [])
      .filter((e) => e.pr)
      .map((e) => ({
        exercicioNome: e.exercicioNome, cargaKg: e.pr!.cargaKg,
        repeticoes: e.pr!.repeticoes, data: e.pr!.data,
        evolucaoKg: e.evolucaoKg,
      })),
    pontos: pontos ? {
      total: pontos.total, rankingOptin: pontos.rankingOptin,
      periodoDias: pontos.periodoDias,
    } : null,
  };
}
