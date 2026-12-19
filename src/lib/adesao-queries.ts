// Fase C — adesão do aluno: acesso ao banco.
// Isolamento: toda query filtra por academiaId e passa por
// clienteVisivel (admin = tenant; personal = dele/sem personal/etapa
// dele; aluno = só o próprio cadastro). Aluno registra diário e check
// das próprias metas; meta pode nascer do treinador ou do aluno.
// Notificações via notificar() com travas anti-spam de lib/adesao.ts:
// aviso de registro ao personal 1x/dia/aluno; lembrete de retorno ao
// aluno que sumiu 1x a cada 3 dias (manual no painel — não há cron
// seguro no app hoje, lembrete agendado fica como pendência).
import { and, asc, desc, eq, inArray, isNull, like, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { numeroNaFaixa, parseData } from './prescricao';
import {
  avisarPersonalRegistro, clienteDoAluno, clienteVisivel,
  criarRegistro, getPrescricao, type PrescricaoUser,
} from './prescricao-queries';
import { notificar } from './notificar';
import {
  checkBateuAlvo, podeEnviarLembrete, resumoUltimos7Dias, statusAdesao,
  streakChecks, validarMeta, META_TIPO_LABEL,
} from './adesao';

export type AdesaoUser = PrescricaoUser;
type Dados = Record<string, unknown>;

const hoje = () => new Date().toISOString().slice(0, 10);

async function metasComChecks(academiaId: string, clienteId: string, hojeISO: string) {
  const metas = await db.select().from(schema.metas)
    .where(and(
      eq(schema.metas.academiaId, academiaId),
      eq(schema.metas.clienteId, clienteId),
    )).orderBy(desc(schema.metas.ativo), asc(schema.metas.createdAt));
  const ids = metas.map((m) => m.id);
  const checks = ids.length
    ? await db.select().from(schema.metaChecks)
        .where(and(
          eq(schema.metaChecks.academiaId, academiaId),
          inArray(schema.metaChecks.metaId, ids),
        )).orderBy(desc(schema.metaChecks.data))
    : [];
  return metas.map((meta) => {
    const meus = checks.filter((c) => c.metaId === meta.id);
    const checkHoje = meus.find((c) => c.data === hojeISO) ?? null;
    return {
      ...meta,
      tipoLabel: META_TIPO_LABEL[meta.tipo as keyof typeof META_TIPO_LABEL] ?? meta.tipo,
      checkHoje,
      feitoHoje: checkHoje?.feito === true,
      bateuAlvoHoje: checkHoje
        ? checkBateuAlvo(checkHoje.feito, checkHoje.valor, meta.alvo)
        : false,
      streak: streakChecks(meus.filter((c) => c.feito).map((c) => c.data), hojeISO),
      totalChecks: meus.filter((c) => c.feito).length,
      checksRecentes: meus.slice(0, 14),
    };
  });
}

/** Treino/dieta ativos resumidos para a tela de adesão do aluno. */
async function ativosDoAluno(user: AdesaoUser, cliente: { id: string; userId: string | null }) {
  const [treinos, prescricao] = await Promise.all([
    cliente.userId
      ? db.select({
          id: schema.treinos.id, nome: schema.treinos.nome,
          observacoes: schema.treinos.observacoes, fase: schema.treinos.fase,
          diaSemana: schema.treinos.diaSemana, createdAt: schema.treinos.createdAt,
        }).from(schema.treinos).where(and(
          eq(schema.treinos.academiaId, user.academiaId),
          eq(schema.treinos.alunoId, cliente.userId),
          eq(schema.treinos.ativo, true),
        )).orderBy(desc(schema.treinos.createdAt)).limit(1)
      : Promise.resolve([]),
    getPrescricao(user, cliente.id),
  ]);
  const dieta = prescricao?.planosAlimentares.find((p) => p.ativo) ?? null;
  return {
    treinoAtivo: treinos[0] ?? null,
    dietaAtiva: dieta
      ? { id: dieta.id, titulo: dieta.titulo, objetivo: dieta.objetivo,
          kcalMeta: dieta.kcalMeta, observacoes: dieta.observacoes,
          refeicoes: dieta.refeicoes.map((r) => ({ nome: r.nome, horario: r.horario })) }
      : null,
    orientacoes: prescricao?.orientacoes ?? [],
    feedbacksTreinador: (prescricao?.feedbacks ?? [])
      .filter((f) => f.autorTipo === 'treinador').slice(0, 5),
  };
}

/**
 * Adesão de um cliente (diário, metas+streak, orientações, ativos).
 * Null quando o cliente não é visível para o usuário.
 */
export async function getAdesao(user: AdesaoUser, clienteId: string) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const hojeISO = hoje();
  const [diario, metas, ativos] = await Promise.all([
    db.select().from(schema.diarioRegistros)
      .where(and(
        eq(schema.diarioRegistros.academiaId, user.academiaId),
        eq(schema.diarioRegistros.clienteId, clienteId),
      )).orderBy(desc(schema.diarioRegistros.data)).limit(60),
    metasComChecks(user.academiaId, clienteId, hojeISO),
    ativosDoAluno(user, cliente),
  ]);
  const ultimoRegistro = diario[0]?.data ?? null;
  return {
    cliente: {
      id: cliente.id, nome: cliente.nome, userId: cliente.userId,
      personalId: cliente.personalId,
    },
    hoje: hojeISO,
    diario,
    registroHoje: diario.find((d) => d.data === hojeISO) ?? null,
    metas,
    metasAtivas: metas.filter((m) => m.ativo),
    ...ativos,
    resumo7d: resumoUltimos7Dias(diario, hojeISO),
    ...statusAdesao(ultimoRegistro, hojeISO),
    ultimoRegistro,
  };
}

/** Adesão do próprio aluno (resolve pelo login). Null sem cadastro. */
export async function getAdesaoAluno(user: AdesaoUser) {
  if (user.role !== 'aluno') return null;
  const cliente = await clienteDoAluno(user);
  return cliente ? getAdesao(user, cliente.id) : null;
}

/** Diário do dia (reusa criarRegistro: upsert + aviso anti-spam). */
export async function registrarDiario(user: AdesaoUser, clienteId: string, d: Dados) {
  return criarRegistro(user, clienteId, 'diario', d);
}

/**
 * Cria meta/hábito. Treinador cria para cliente visível; aluno cria a
 * própria. Avisa o outro lado (aluno quando treinador cria).
 */
export async function criarMeta(user: AdesaoUser, clienteId: string, d: Dados) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const meta = validarMeta(d);
  const [row] = await db.insert(schema.metas).values({
    academiaId: user.academiaId, clienteId, autorId: user.id,
    titulo: meta.titulo, descricao: meta.descricao, tipo: meta.tipo,
    alvo: meta.alvo === null ? null : String(meta.alvo), unidade: meta.unidade,
  }).returning();
  if (user.role !== 'aluno' && cliente.userId) {
    try {
      await notificar(user.academiaId, cliente.userId, 'ADESAO',
        'Nova meta do seu treinador', meta.titulo, '/app/adesao', cliente.id);
    } catch { /* aviso acessório */ }
  }
  return row;
}

/** Inativa/reativa meta (aluno: só a dele; treinador: cliente visível). */
export async function definirMetaAtiva(
  user: AdesaoUser, clienteId: string, metaId: string, ativo: boolean,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [row] = await db.update(schema.metas)
    .set({ ativo, updatedAt: new Date() })
    .where(and(
      eq(schema.metas.id, metaId),
      eq(schema.metas.academiaId, user.academiaId),
      eq(schema.metas.clienteId, clienteId),
    )).returning();
  return row ?? null;
}

/**
 * Check diário da meta (upsert por meta/dia). Aluno marca a própria;
 * treinador pode marcar pelo cliente visível. Primeiro check feito do
 * dia avisa o personal (trava 1x/dia compartilhada com o diário).
 */
export async function registrarCheck(
  user: AdesaoUser, clienteId: string, metaId: string, d: Dados,
) {
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  const [meta] = await db.select().from(schema.metas)
    .where(and(
      eq(schema.metas.id, metaId),
      eq(schema.metas.academiaId, user.academiaId),
      eq(schema.metas.clienteId, clienteId),
    )).limit(1);
  if (!meta) throw new Error('Meta não pertence a este aluno');
  if (!meta.ativo) throw new Error('Meta inativa não recebe check');
  const data = parseData(d.data) ?? hoje();
  if (data > hoje()) throw new Error('Check não pode ser em data futura');
  const feito = d.feito === false || d.feito === 'false' ? false : true;
  const valor = numeroNaFaixa(d.valor, 0, 1_000_000);
  const [existente] = await db.select({ id: schema.metaChecks.id })
    .from(schema.metaChecks)
    .where(and(
      eq(schema.metaChecks.metaId, metaId),
      eq(schema.metaChecks.data, data),
    )).limit(1);
  const [row] = await db.insert(schema.metaChecks).values({
    academiaId: user.academiaId, metaId, clienteId, autorId: user.id,
    data, feito, valor: valor === null ? null : String(valor),
  }).onConflictDoUpdate({
    target: [schema.metaChecks.metaId, schema.metaChecks.data],
    set: {
      feito, autorId: user.id, updatedAt: new Date(),
      ...(valor === null ? {} : { valor: String(valor) }),
    },
  }).returning();
  if (!existente && feito && data === hoje()) {
    await avisarPersonalRegistro(user, cliente, `Marcou a meta "${meta.titulo}" hoje.`);
  }
  return row;
}

/** Orientação do treinador visível ao aluno (nota visivelAluno + push). */
export async function criarOrientacao(user: AdesaoUser, clienteId: string, d: Dados) {
  if (user.role === 'aluno') throw new Error('Aluno não cria orientação');
  return criarRegistro(user, clienteId, 'nota', { ...d, visivelAluno: true });
}

/**
 * Painel do professor: adesão por aluno visível (quem registrou, quem
 * sumiu). Ordenado por risco: sumiu/nunca primeiro, depois atenção.
 */
export async function painelAdesao(user: AdesaoUser) {
  if (user.role === 'aluno') return null;
  const hojeISO = hoje();
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  const clientes = await db.select({
    id: schema.clientes.id, nome: schema.clientes.nome,
    userId: schema.clientes.userId, personalId: schema.clientes.personalId,
    etapa: schema.clientes.etapa, fotoUrl: schema.clientes.fotoUrl,
  }).from(schema.clientes).where(and(...condicoes))
    .orderBy(asc(schema.clientes.nome));
  const ids = clientes.map((c) => c.id);
  const [diarios, metas, checks] = ids.length
    ? await Promise.all([
        db.select().from(schema.diarioRegistros)
          .where(and(
            eq(schema.diarioRegistros.academiaId, user.academiaId),
            inArray(schema.diarioRegistros.clienteId, ids),
          )).orderBy(desc(schema.diarioRegistros.data)),
        db.select().from(schema.metas)
          .where(and(
            eq(schema.metas.academiaId, user.academiaId),
            inArray(schema.metas.clienteId, ids),
            eq(schema.metas.ativo, true),
          )),
        db.select().from(schema.metaChecks)
          .where(and(
            eq(schema.metaChecks.academiaId, user.academiaId),
            inArray(schema.metaChecks.clienteId, ids),
            eq(schema.metaChecks.data, hojeISO),
            eq(schema.metaChecks.feito, true),
          )),
      ])
    : [[], [], []];
  const ordem = { sumiu: 0, nunca: 1, atencao: 2, em_dia: 3 } as const;
  const alunos = clientes.map((cliente) => {
    const meus = diarios.filter((d) => d.clienteId === cliente.id);
    const ultimoRegistro = meus[0]?.data ?? null;
    const { status, diasSemRegistrar } = statusAdesao(ultimoRegistro, hojeISO);
    return {
      ...cliente,
      ultimoRegistro,
      status,
      diasSemRegistrar,
      registrouHoje: ultimoRegistro === hojeISO,
      resumo7d: resumoUltimos7Dias(meus, hojeISO),
      metasAtivas: metas.filter((m) => m.clienteId === cliente.id).length,
      checksHoje: checks.filter((c) => c.clienteId === cliente.id).length,
    };
  }).sort((a, b) =>
    ordem[a.status] - ordem[b.status]
    || (b.diasSemRegistrar ?? 999) - (a.diasSemRegistrar ?? 999)
    || a.nome.localeCompare(b.nome));
  return {
    hoje: hojeISO,
    alunos,
    totais: {
      alunos: alunos.length,
      registraramHoje: alunos.filter((a) => a.registrouHoje).length,
      emDia: alunos.filter((a) => a.status === 'em_dia').length,
      atencao: alunos.filter((a) => a.status === 'atencao').length,
      sumiram: alunos.filter((a) => a.status === 'sumiu' || a.status === 'nunca').length,
    },
  };
}

/**
 * Lembrete de retorno ao aluno que sumiu (manual, pelo painel).
 * Trava anti-spam: 1 a cada 3 dias por aluno. Sem login, não envia.
 */
export async function enviarLembreteRetorno(user: AdesaoUser, clienteId: string) {
  if (user.role === 'aluno') throw new Error('Aluno não envia lembrete');
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  if (!cliente.userId) {
    throw new Error('Aluno sem login vinculado: lembrete não tem para onde ir');
  }
  const [ultimo] = await db.select({ createdAt: schema.notificacoes.createdAt })
    .from(schema.notificacoes)
    .where(and(
      eq(schema.notificacoes.academiaId, user.academiaId),
      eq(schema.notificacoes.userId, cliente.userId),
      eq(schema.notificacoes.tipo, 'ADESAO'),
      eq(schema.notificacoes.referenciaId, cliente.id),
      like(schema.notificacoes.titulo, 'Sentimos sua falta%'),
    )).orderBy(desc(schema.notificacoes.createdAt)).limit(1);
  if (!podeEnviarLembrete(ultimo?.createdAt?.toISOString() ?? null, hoje())) {
    return { enviado: false, motivo: 'Lembrete já enviado nos últimos 3 dias (anti-spam)' };
  }
  await notificar(user.academiaId, cliente.userId, 'ADESAO',
    'Sentimos sua falta por aqui',
    'Que tal registrar seu dia e retomar suas metas? Seu treinador está acompanhando.',
    '/app/adesao', cliente.id);
  return { enviado: true, motivo: null };
}
