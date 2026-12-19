import { and, desc, eq, gte, inArray, isNull, or, sql as dsql } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { hashPassword } from './auth';
import { normalizarTelefone, telefoneValido } from './telefone';

// Fase 1 — multi-academia: TODA query de negócio recebe academiaId e filtra
// por ele. Nenhuma função aqui lista dados sem tenant. O único "vazamento"
// intencional e pré-existente é o aluno sem personal vinculado, visível a
// qualquer personal — agora restrito ao mesmo tenant (ver
// listarAlunosDoPersonal). Treino_exercicios não tem academiaId própria:
// o tenant vem do treino, validado em salvarTreinoComExercicios.

export const GRUPO_LABEL: Record<string, string> = {
  peito: 'Peito',
  costas: 'Costas',
  pernas: 'Pernas',
  ombros: 'Ombros',
  bracos: 'Braços',
  core: 'Core',
  cardio: 'Cardio',
  fullbody: 'Full Body',
};

export function hojeISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function num(v: string | number | null): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Busca um usuário só se ele pertencer ao tenant informado. */
export async function getUsuarioDoTenant(userId: string, academiaId: string) {
  const [row] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), eq(schema.users.academiaId, academiaId)))
    .limit(1);
  return row ?? null;
}

export async function getTreinoCompleto(treinoId: string, alunoId: string, academiaId: string) {
  const [treino] = await db
    .select()
    .from(schema.treinos)
    .where(
      and(
        eq(schema.treinos.id, treinoId),
        eq(schema.treinos.alunoId, alunoId),
        eq(schema.treinos.academiaId, academiaId),
        // Fase B: aluno só abre o treino ativo.
        eq(schema.treinos.ativo, true),
      ),
    )
    .limit(1);

  if (!treino) return null;

  const itens = await db
    .select({
      id: schema.treinoExercicios.id,
      series: schema.treinoExercicios.series,
      repeticoes: schema.treinoExercicios.repeticoes,
      carga: schema.treinoExercicios.carga,
      descansoSegundos: schema.treinoExercicios.descansoSegundos,
      ordem: schema.treinoExercicios.ordem,
      exercicioId: schema.exercicios.id,
      nome: schema.exercicios.nome,
      grupoMuscular: schema.exercicios.grupoMuscular,
      descricao: schema.exercicios.descricao,
      videoUrl: schema.exercicios.videoUrl,
    })
    .from(schema.treinoExercicios)
    .innerJoin(schema.exercicios, eq(schema.exercicios.id, schema.treinoExercicios.exercicioId))
    .where(eq(schema.treinoExercicios.treinoId, treinoId))
    .orderBy(schema.treinoExercicios.ordem);

  const [personal] = await db
    .select({ nome: schema.users.nome, cref: schema.users.cref })
    .from(schema.users)
    .where(
      and(eq(schema.users.id, treino.personalId), eq(schema.users.academiaId, academiaId)),
    )
    .limit(1);

  const [ultima] = await db
    .select({
      dataExecucao: schema.execucoes.dataExecucao,
      cargaReal: schema.execucoes.cargaReal,
      concluido: schema.execucoes.concluido,
    })
    .from(schema.execucoes)
    .where(
      and(
        eq(schema.execucoes.treinoId, treinoId),
        eq(schema.execucoes.alunoId, alunoId),
        eq(schema.execucoes.academiaId, academiaId),
      ),
    )
    .orderBy(desc(schema.execucoes.dataExecucao))
    .limit(1);

  return { treino, itens, personal: personal ?? null, ultimaExecucao: ultima ?? null };
}

export async function listarTreinosDoAluno(alunoId: string, academiaId: string) {
  const treinos = await db
    .select({
      id: schema.treinos.id,
      nome: schema.treinos.nome,
      observacoes: schema.treinos.observacoes,
      ativo: schema.treinos.ativo,
      fase: schema.treinos.fase,
      diaSemana: schema.treinos.diaSemana,
      personalNome: schema.users.nome,
    })
    .from(schema.treinos)
    .innerJoin(schema.users, eq(schema.users.id, schema.treinos.personalId))
    .where(and(eq(schema.treinos.alunoId, alunoId), eq(schema.treinos.academiaId, academiaId), eq(schema.treinos.ativo, true)))
    .orderBy(schema.treinos.createdAt);

  if (treinos.length === 0) return [];

  const ids = treinos.map((t) => t.id);
  const execucoes = await db
    .select({
      treinoId: schema.execucoes.treinoId,
      dataExecucao: schema.execucoes.dataExecucao,
      concluido: schema.execucoes.concluido,
      cargaReal: schema.execucoes.cargaReal,
    })
    .from(schema.execucoes)
    .where(
      and(
        inArray(schema.execucoes.treinoId, ids),
        eq(schema.execucoes.academiaId, academiaId),
      ),
    )
    .orderBy(desc(schema.execucoes.dataExecucao));

  const today = hojeISO();

  return treinos.map((t) => {
    const doTreino = execucoes.filter((e) => e.treinoId === t.id);
    const concluidas = doTreino.filter((e) => e.concluido);
    return {
      ...t,
      totalExecucoes: doTreino.length,
      concluidas: concluidas.length,
      ultimaExecucao: concluidas[0] ?? null,
      feitoHoje: doTreino.some((e) => e.dataExecucao === today && e.concluido),
    };
  });
}

export async function historicoExecucoes(alunoId: string, limite = 30, academiaId?: string) {
  const condicoes = [eq(schema.execucoes.alunoId, alunoId)];
  if (academiaId) condicoes.push(eq(schema.execucoes.academiaId, academiaId));
  return db
    .select({
      id: schema.execucoes.id,
      dataExecucao: schema.execucoes.dataExecucao,
      concluido: schema.execucoes.concluido,
      cargaReal: schema.execucoes.cargaReal,
      observacao: schema.execucoes.observacao,
      treinoId: schema.treinos.id,
      treinoNome: schema.treinos.nome,
    })
    .from(schema.execucoes)
    .innerJoin(schema.treinos, eq(schema.treinos.id, schema.execucoes.treinoId))
    .where(and(...condicoes))
    .orderBy(desc(schema.execucoes.dataExecucao), desc(schema.execucoes.createdAt))
    .limit(limite);
}

export async function metricasEvolucao(alunoId: string, semanas = 8, academiaId?: string) {
  const hoje = new Date();
  const inicio = new Date(hoje);
  inicio.setDate(inicio.getDate() - 7 * semanas - 3);
  const inicioISO = inicio.toISOString().slice(0, 10);

  const condicoes = [
    eq(schema.execucoes.alunoId, alunoId),
    gte(schema.execucoes.dataExecucao, inicioISO),
  ];
  if (academiaId) condicoes.push(eq(schema.execucoes.academiaId, academiaId));

  const execucoes = await db
    .select({
      dataExecucao: schema.execucoes.dataExecucao,
      cargaReal: schema.execucoes.cargaReal,
      concluido: schema.execucoes.concluido,
      treinoId: schema.execucoes.treinoId,
      treinoNome: schema.treinos.nome,
    })
    .from(schema.execucoes)
    .innerJoin(schema.treinos, eq(schema.treinos.id, schema.execucoes.treinoId))
    .where(and(...condicoes))
    .orderBy(schema.execucoes.dataExecucao);

  const concluidas = execucoes.filter((e) => e.concluido);

  const dias = new Set(concluidas.map((e) => e.dataExecucao));
  let streak = 0;
  const cursor = new Date(hojeISO() + 'T12:00:00Z');
  if (!dias.has(cursor.toISOString().slice(0, 10))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  while (dias.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  const semanasMap = new Map<string, { volume: number; sessoes: number; inicio: string }>();
  for (let i = semanas - 1; i >= 0; i -= 1) {
    const ref = new Date(hoje);
    ref.setDate(ref.getDate() - i * 7);
    const segunda = new Date(ref);
    const dow = (segunda.getUTCDay() + 6) % 7;
    segunda.setUTCDate(segunda.getUTCDate() - dow);
    semanasMap.set(segunda.toISOString().slice(0, 10), {
      volume: 0,
      sessoes: 0,
      inicio: segunda.toISOString().slice(0, 10),
    });
  }
  for (const e of concluidas) {
    const d = new Date(e.dataExecucao + 'T12:00:00Z');
    const dow = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dow);
    const slot = semanasMap.get(d.toISOString().slice(0, 10));
    if (slot) {
      slot.volume += num(e.cargaReal) ?? 0;
      slot.sessoes += 1;
    }
  }

  const porTreino = new Map<string, { nome: string; pontos: { data: string; carga: number }[] }>();
  for (const e of concluidas) {
    const carga = num(e.cargaReal);
    if (carga === null) continue;
    const item = porTreino.get(e.treinoId) ?? { nome: e.treinoNome, pontos: [] };
    item.pontos.push({ data: e.dataExecucao, carga });
    porTreino.set(e.treinoId, item);
  }
  const evolucaoCarga = [...porTreino.entries()]
    .map(([treinoId, v]) => {
      const pontos = [...v.pontos].sort((a, b) => a.data.localeCompare(b.data));
      const ultimo = pontos[pontos.length - 1]?.carga ?? 0;
      const primeiro = pontos[0]?.carga ?? 0;
      return {
        treinoId,
        treinoNome: v.nome,
        pontos,
        primeiro,
        ultimo,
        variacao: ultimo - primeiro,
      };
    })
    .filter((e) => e.pontos.length > 0)
    .sort((a, b) => b.variacao - a.variacao);

  const volumes = [...semanasMap.values()].map((s) => s.volume);
  const semanasAtivas = volumes.filter((v) => v > 0);

  return {
    streak,
    sessoesConcluidas: concluidas.length,
    volumeTotal: volumes.reduce((a, b) => a + b, 0),
    volumeMedio: semanasAtivas.length
      ? Math.round(volumes.reduce((a, b) => a + b, 0) / semanasAtivas.length)
      : 0,
    semanas: [...semanasMap.values()],
    evolucaoCarga,
    ultimoTreino: concluidas.length
      ? {
          nome: concluidas[concluidas.length - 1].treinoNome,
          data: concluidas[concluidas.length - 1].dataExecucao,
        }
      : null,
  };
}

export async function getAnamnese(alunoId: string, academiaId: string) {
  const [row] = await db
    .select()
    .from(schema.anamneses)
    .where(
      and(eq(schema.anamneses.alunoId, alunoId), eq(schema.anamneses.academiaId, academiaId)),
    )
    .limit(1);
  return row ?? null;
}

export async function salvarAnamnese(
  alunoId: string,
  respostas: Record<string, string>,
  academiaId: string,
) {
  const aluno = await getUsuarioDoTenant(alunoId, academiaId);
  if (!aluno || aluno.role !== 'aluno') throw new Error('Aluno não encontrado nesta academia');
  const [row] = await db
    .insert(schema.anamneses)
    .values({ alunoId, academiaId, respostas })
    .onConflictDoUpdate({
      target: schema.anamneses.alunoId,
      set: { respostas, updatedAt: dsql`now()` },
    })
    .returning();
  return row;
}

/** Lista de usuários do tenant, para o painel do admin (só leitura). */
export async function listarUsuariosDaAcademia(academiaId: string) {
  return db
    .select({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      role: schema.users.role,
      personalId: schema.users.personalId,
      cref: schema.users.cref,
      telefone: schema.users.telefone,
      ativo: schema.users.ativo,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(eq(schema.users.academiaId, academiaId))
    .orderBy(schema.users.role, schema.users.nome);
}

export async function listarAlunosDoPersonal(
  personalId: string,
  academiaId: string,
  isAdmin = false,
) {
  // Admin: todos os alunos do tenant. Personal: só os próprios alunos e os
  // ainda sem personal vinculado (regra pré-existente, agora dentro do tenant).
  const condicaoVinculo = isAdmin
    ? undefined
    : or(eq(schema.users.personalId, personalId), isNull(schema.users.personalId));
  const condicoes = [
    eq(schema.users.role, 'aluno'),
    eq(schema.users.academiaId, academiaId),
    ...(condicaoVinculo ? [condicaoVinculo] : []),
  ];
  const alunos = await db
    .select({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      telefone: schema.users.telefone,
      avatarUrl: schema.users.avatarUrl,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(and(...condicoes))
    .orderBy(schema.users.nome);

  if (alunos.length === 0) return [];

  const alunoIds = alunos.map((a) => a.id);

  const [anamnesesRows, treinosRows, execucoesRows, clientesRows] = await Promise.all([
    db
      .select({ alunoId: schema.anamneses.alunoId, updatedAt: schema.anamneses.updatedAt })
      .from(schema.anamneses)
      .where(
        and(
          inArray(schema.anamneses.alunoId, alunoIds),
          eq(schema.anamneses.academiaId, academiaId),
        ),
      ),
    db
      .select({
        id: schema.treinos.id,
        alunoId: schema.treinos.alunoId,
        nome: schema.treinos.nome,
      })
      .from(schema.treinos)
      .where(
        and(
          inArray(schema.treinos.alunoId, alunoIds),
          eq(schema.treinos.academiaId, academiaId),
        ),
      ),
    db
      .select({
        alunoId: schema.execucoes.alunoId,
        dataExecucao: schema.execucoes.dataExecucao,
        concluido: schema.execucoes.concluido,
      })
      .from(schema.execucoes)
      .where(
        and(
          inArray(schema.execucoes.alunoId, alunoIds),
          eq(schema.execucoes.academiaId, academiaId),
        ),
      )
      .orderBy(desc(schema.execucoes.dataExecucao)),
    // Fase A: cadastro CRM vinculado (ficha única) de cada aluno, se houver.
    db
      .select({ id: schema.clientes.id, userId: schema.clientes.userId })
      .from(schema.clientes)
      .where(
        and(
          inArray(schema.clientes.userId, alunoIds),
          eq(schema.clientes.academiaId, academiaId),
        ),
      ),
  ]);

  const clientePorAluno = new Map(clientesRows.map((c) => [c.userId, c.id]));
  const anamnesesSet = new Map(anamnesesRows.map((a) => [a.alunoId, a.updatedAt]));

  return alunos.map((a) => {
    const doAlunoTreinos = treinosRows.filter((t) => t.alunoId === a.id);
    const doAlunoExecucoes = execucoesRows.filter((e) => e.alunoId === a.id && e.concluido);
    return {
      ...a,
      clienteId: clientePorAluno.get(a.id) ?? null,
      totalTreinos: doAlunoTreinos.length,
      treinos: doAlunoTreinos,
      totalSessoes: doAlunoExecucoes.length,
      ultimaSessao: doAlunoExecucoes[0]?.dataExecucao ?? null,
      temAnamnese: anamnesesSet.has(a.id),
      anamneseAtualizadaEm: anamnesesSet.get(a.id) ?? null,
    };
  });
}

export async function getAlunoDetalhes(
  alunoId: string,
  personalId: string,
  academiaId: string,
  isAdmin = false,
) {
  const condicaoVinculo = isAdmin
    ? undefined
    : or(eq(schema.users.personalId, personalId), isNull(schema.users.personalId));
  const condicoes = [
    eq(schema.users.id, alunoId),
    eq(schema.users.role, 'aluno'),
    eq(schema.users.academiaId, academiaId),
    ...(condicaoVinculo ? [condicaoVinculo] : []),
  ];
  const [aluno] = await db
    .select({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      telefone: schema.users.telefone,
      avatarUrl: schema.users.avatarUrl,
      cref: schema.users.cref,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(and(...condicoes))
    .limit(1);

  if (!aluno) return null;

  const [anamnese, treinos, ultimasExecucoes] = await Promise.all([
    db
      .select()
      .from(schema.anamneses)
      .where(
        and(eq(schema.anamneses.alunoId, alunoId), eq(schema.anamneses.academiaId, academiaId)),
      )
      .limit(1),
    listarTreinosDoAluno(alunoId, academiaId),
    historicoExecucoes(alunoId, 10, academiaId),
  ]);

  return {
    aluno,
    anamnese: anamnese[0] ?? null,
    treinos,
    ultimasExecucoes,
  };
}

export async function listarExerciciosCatalogo(grupo: string | undefined, academiaId: string) {
  const condicoes = [eq(schema.exercicios.academiaId, academiaId)];
  if (grupo && grupo !== 'todos') {
    condicoes.push(eq(schema.exercicios.grupoMuscular, grupo as any));
  }
  return db
    .select()
    .from(schema.exercicios)
    .where(and(...condicoes))
    .orderBy(schema.exercicios.grupoMuscular, schema.exercicios.nome);
}

export interface SalvarTreinoInput {
  id?: string;
  nome: string;
  alunoId: string;
  personalId: string;
  academiaId: string;
  role?: string;
  observacoes?: string | null;
  itens: Array<{
    exercicioId: string;
    series: number;
    repeticoes: string;
    carga?: number | null;
    descansoSegundos?: number | null;
    ordem: number;
  }>;
}

export async function salvarTreinoComExercicios(dados: SalvarTreinoInput) {
  // Validação de tenant antes de qualquer escrita: aluno e exercícios têm
  // que pertencer à academia de quem está prescrevendo.
  const aluno = await getUsuarioDoTenant(dados.alunoId, dados.academiaId);
  if (!aluno || aluno.role !== 'aluno') {
    throw new Error('Aluno não encontrado ou fora da sua academia');
  }
  // Trava pelo vinculo: personal so prescreve para aluno vinculado a ele.
  // Admin (que tambem e treinador) prescreve para qualquer aluno do tenant.
  if (dados.role !== 'admin' && aluno.personalId !== dados.personalId) {
    throw new Error('Aluno nao esta vinculado a voce');
  }
  const exercicioIds = [...new Set(dados.itens.map((i) => i.exercicioId))];
  if (exercicioIds.length > 0) {
    const exercicios = await db
      .select({ id: schema.exercicios.id })
      .from(schema.exercicios)
      .where(
        and(
          inArray(schema.exercicios.id, exercicioIds),
          eq(schema.exercicios.academiaId, dados.academiaId),
        ),
      );
    if (exercicios.length !== exercicioIds.length) {
      throw new Error('Exercício não encontrado ou fora da sua academia');
    }
  }

  let treinoId = dados.id;

  if (treinoId) {
    const [atualizado] = await db
      .update(schema.treinos)
      .set({
        nome: dados.nome,
        alunoId: dados.alunoId,
        observacoes: dados.observacoes ?? null,
        updatedAt: dsql`now()`,
      })
      .where(
        and(
          eq(schema.treinos.id, treinoId),
          eq(schema.treinos.personalId, dados.personalId),
          eq(schema.treinos.academiaId, dados.academiaId),
        ),
      )
      .returning();

    if (!atualizado) throw new Error('Treino não encontrado ou não autorizado');

    await db
      .delete(schema.treinoExercicios)
      .where(eq(schema.treinoExercicios.treinoId, treinoId));
  } else {
    await db.update(schema.treinos).set({ ativo: false, updatedAt: dsql`now()` })
      .where(and(eq(schema.treinos.academiaId, dados.academiaId), eq(schema.treinos.alunoId, dados.alunoId)));
    const [novo] = await db
      .insert(schema.treinos)
      .values({
        nome: dados.nome,
        alunoId: dados.alunoId,
        personalId: dados.personalId,
        academiaId: dados.academiaId,
        observacoes: dados.observacoes ?? null,
      })
      .returning();

    treinoId = novo.id;
  }

  if (dados.itens.length > 0) {
    await db.insert(schema.treinoExercicios).values(
      dados.itens.map((item, idx) => ({
        treinoId: treinoId!,
        exercicioId: item.exercicioId,
        series: item.series ?? 3,
        repeticoes: item.repeticoes || '10-12',
        carga: item.carga !== undefined && item.carga !== null ? String(item.carga) : null,
        descansoSegundos: item.descansoSegundos ?? 60,
        ordem: item.ordem ?? idx,
      })),
    );
  }

  return { id: treinoId };
}

export async function excluirTreino(treinoId: string, personalId: string, academiaId: string) {
  const [removido] = await db
    .delete(schema.treinos)
    .where(
      and(
        eq(schema.treinos.id, treinoId),
        eq(schema.treinos.personalId, personalId),
        eq(schema.treinos.academiaId, academiaId),
      ),
    )
    .returning({ id: schema.treinos.id });
  return removido ?? null;
}

export async function getCargaMuscularDoAluno(alunoId: string, academiaId: string) {
  const { loadOfExercises } = await import('./muscles');

  const treinos = await db
    .select({ id: schema.treinos.id })
    .from(schema.treinos)
    .where(and(eq(schema.treinos.alunoId, alunoId), eq(schema.treinos.academiaId, academiaId)));

  if (treinos.length === 0) return {};

  const treinoIds = treinos.map((t) => t.id);

  const itens = await db
    .select({
      nome: schema.exercicios.nome,
      grupoMuscular: schema.exercicios.grupoMuscular,
      series: schema.treinoExercicios.series,
    })
    .from(schema.treinoExercicios)
    .innerJoin(schema.exercicios, eq(schema.exercicios.id, schema.treinoExercicios.exercicioId))
    .where(inArray(schema.treinoExercicios.treinoId, treinoIds));

  return loadOfExercises(itens);
}

// ---------------------------------------------------------------------------
// Fase 2 — Parte B: admin da academia com escrita + assinaturas (Mercado Pago)
// ---------------------------------------------------------------------------

/** Personals do tenant, para o formulário de vínculo do admin. */
export async function listarPersonalsDaAcademia(academiaId: string) {
  return db
    .select({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      telefone: schema.users.telefone,
      cref: schema.users.cref,
      ativo: schema.users.ativo,
    })
    .from(schema.users)
    .where(and(eq(schema.users.academiaId, academiaId), eq(schema.users.role, 'personal')))
    .orderBy(schema.users.nome);
}

export interface CriarUsuarioInput {
  academiaId: string;
  nome: string;
  email: string;
  senha: string;
  role: 'personal' | 'aluno';
  cref?: string;
  telefone?: string;
}

/**
 * Cria um personal ou aluno no tenant do admin. Admin NÃO se cria por
 * aqui: outro admin só nasce pela WBMonster (criação manual).
 */
export async function criarUsuarioNoTenant(input: CriarUsuarioInput) {
  const emailNorm = input.email.toLowerCase().trim();
  const [existente] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(eq(schema.users.email, emailNorm), eq(schema.users.academiaId, input.academiaId)),
    )
    .limit(1);
  if (existente) throw new Error('E-mail já cadastrado nesta academia');

  if (!telefoneValido(input.telefone)) {
    throw new Error('Telefone inválido — use DDD + número, ex.: (11) 97672-9229');
  }
  const telefone = normalizarTelefone(input.telefone);

  const senhaHash = await hashPassword(input.senha);
  const [user] = await db
    .insert(schema.users)
    .values({
      nome: input.nome.trim(),
      email: emailNorm,
      senhaHash,
      role: input.role,
      provider: 'email',
      cref: input.cref?.trim() || null,
      telefone,
      academiaId: input.academiaId,
    })
    .returning({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      role: schema.users.role,
      personalId: schema.users.personalId,
      cref: schema.users.cref,
      telefone: schema.users.telefone,
      ativo: schema.users.ativo,
      createdAt: schema.users.createdAt,
    });
  return user;
}

export interface AtualizarUsuarioInput {
  academiaId: string;
  id: string;
  atorId: string;
  nome?: string;
  cref?: string | null;
  telefone?: string | null;
  ativo?: boolean;
  senha?: string;
}

/**
 * Atualiza nome, cref, ativo ou senha de um personal/aluno do tenant.
 * Regras: admins não são editáveis por aqui (só pela WBMonster) e
 * ninguém desativa a si mesmo.
 */
export async function atualizarUsuarioNoTenant(input: AtualizarUsuarioInput) {
  const alvo = await getUsuarioDoTenant(input.id, input.academiaId);
  if (!alvo) throw new Error('Usuário não encontrado nesta academia');
  if (alvo.role === 'admin') {
    throw new Error('Admins só podem ser alterados pela WBMonster');
  }
  if (input.ativo === false && input.id === input.atorId) {
    throw new Error('Você não pode desativar a si mesmo');
  }

  if (!telefoneValido(input.telefone ?? undefined)) {
    throw new Error('Telefone inválido — use DDD + número, ex.: (11) 97672-9229');
  }

  const patch: Record<string, unknown> = { updatedAt: dsql`now()` };
  if (input.nome !== undefined) patch.nome = input.nome.trim();
  if (input.cref !== undefined) patch.cref = input.cref?.trim() || null;
  if (input.telefone !== undefined) patch.telefone = normalizarTelefone(input.telefone);
  if (input.ativo !== undefined) patch.ativo = input.ativo;
  if (input.senha) patch.senhaHash = await hashPassword(input.senha);

  const [atualizado] = await db
    .update(schema.users)
    .set(patch)
    .where(and(eq(schema.users.id, input.id), eq(schema.users.academiaId, input.academiaId)))
    .returning({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      role: schema.users.role,
      personalId: schema.users.personalId,
      cref: schema.users.cref,
      telefone: schema.users.telefone,
      ativo: schema.users.ativo,
      createdAt: schema.users.createdAt,
    });
  return atualizado;
}

export interface VincularInput {
  academiaId: string;
  alunoId: string;
  personalId: string | null;
}

/**
 * Vincula um aluno a um personal do MESMO tenant (ou desvincula, com
 * personalId null). Aluno e personal fora do tenant são rejeitados.
 */
export async function vincularAlunoAPersonal(input: VincularInput) {
  const aluno = await getUsuarioDoTenant(input.alunoId, input.academiaId);
  if (!aluno || aluno.role !== 'aluno') {
    throw new Error('Aluno não encontrado nesta academia');
  }
  if (input.personalId) {
    const personal = await getUsuarioDoTenant(input.personalId, input.academiaId);
    if (!personal || personal.role !== 'personal') {
      throw new Error('Personal não encontrado nesta academia');
    }
  }

  const [atualizado] = await db
    .update(schema.users)
    .set({ personalId: input.personalId, updatedAt: dsql`now()` })
    .where(and(eq(schema.users.id, input.alunoId), eq(schema.users.academiaId, input.academiaId)))
    .returning({
      id: schema.users.id,
      nome: schema.users.nome,
      email: schema.users.email,
      role: schema.users.role,
      personalId: schema.users.personalId,
      telefone: schema.users.telefone,
      ativo: schema.users.ativo,
    });
  return atualizado;
}

// ---- Assinaturas (Mercado Pago) ----

/** Assinatura mais recente da academia, ou null quando não há nenhuma. */
export async function getAssinaturaDaAcademia(academiaId: string) {
  const [row] = await db
    .select()
    .from(schema.assinaturas)
    .where(eq(schema.assinaturas.academiaId, academiaId))
    .orderBy(desc(schema.assinaturas.createdAt))
    .limit(1);
  return row ?? null;
}

/** Assinatura pela referência externa (join key com o Mercado Pago). */
export async function getAssinaturaPorReferenciaExterna(referenciaExterna: string) {
  const [row] = await db
    .select()
    .from(schema.assinaturas)
    .where(eq(schema.assinaturas.referenciaExterna, referenciaExterna))
    .limit(1);
  return row ?? null;
}

export interface MarcarPagaInput {
  referenciaExterna: string;
  mpPaymentId?: string;
  mpPreapprovalId?: string;
  proximaCobranca?: string;
}

/** Marca a assinatura como ATIVA após pagamento/aprovação confirmados. */
export async function marcarAssinaturaPaga(input: MarcarPagaInput) {
  const patch: Record<string, unknown> = { status: 'ATIVA', updatedAt: dsql`now()` };
  if (input.mpPaymentId) patch.mpPaymentId = input.mpPaymentId;
  if (input.mpPreapprovalId) patch.mpPreapprovalId = input.mpPreapprovalId;
  if (input.proximaCobranca) patch.proximaCobranca = input.proximaCobranca;
  const [row] = await db
    .update(schema.assinaturas)
    .set(patch)
    .where(eq(schema.assinaturas.referenciaExterna, input.referenciaExterna))
    .returning();
  return row ?? null;
}

/** Volta a assinatura para PENDENTE (pagamento recusado/expirado). */
export async function marcarAssinaturaPendente(input: { referenciaExterna: string }) {
  const [row] = await db
    .update(schema.assinaturas)
    .set({ status: 'PENDENTE', updatedAt: dsql`now()` })
    .where(eq(schema.assinaturas.referenciaExterna, input.referenciaExterna))
    .returning();
  return row ?? null;
}
