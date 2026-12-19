// Fase A — ficha única do aluno: acesso ao banco.
// Junta clientes (CRM/prescrição/financeiro) + users aluno (anamnese/
// treinos/execuções) via clientes.user_id. Toda query filtra por
// academiaId e pelo cliente/aluno da ficha — nunca pelo id da URL sozinho.
// Segurança: vale a regra MAIS RESTRITIVA das duas metades (ficha.ts
// podeVerFichaCompleta). Financeiro escopado por cliente_id+academia_id
// na query (sem carregar o livro inteiro) e só com permissão 'financeiro'
// para personal (admin sempre; aluno só o dele). Notas internas nunca vão
// para a visão do aluno.
import { and, asc, desc, eq } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { getCliente } from './clientes-queries';
import { ENTREGA_LABEL, type EntregaTipo } from './clientes';
import { ehInadimplente, formatarCentavos, hojeISO } from './financeiro';
import { temPermissao } from './plataforma-queries';
import { clienteDoAluno, getPrescricao, type PrescricaoUser } from './prescricao-queries';
import {
  alertasFicha, frequenciaExecucoes, ordenarTimeline, planoVigente,
  podeVerFichaCompleta, treinoVigente, type EventoTimeline,
} from './ficha';
import { resumoOperacaoCliente } from './operacao-queries';
import {
  checkBateuAlvo, resumoUltimos7Dias, statusAdesao, streakChecks,
  META_TIPO_LABEL,
} from './adesao';

export type FichaUser = PrescricaoUser;

const iso = (d: Date | string | null | undefined): string | null =>
  !d ? null : (typeof d === 'string' ? d : d.toISOString());

async function nomeDoUsuario(academiaId: string, userId: string | null) {
  if (!userId) return null;
  const [row] = await db.select({ nome: schema.users.nome })
    .from(schema.users)
    .where(and(eq(schema.users.id, userId), eq(schema.users.academiaId, academiaId)))
    .limit(1);
  return row?.nome ?? null;
}

/** Login do aluno vinculado ao cliente (só campos de exibição). */
async function loginDoCliente(academiaId: string, userId: string | null) {
  if (!userId) return null;
  const [row] = await db.select({
    id: schema.users.id, nome: schema.users.nome, email: schema.users.email,
    telefone: schema.users.telefone, avatarUrl: schema.users.avatarUrl,
    personalId: schema.users.personalId, ativo: schema.users.ativo,
    createdAt: schema.users.createdAt,
  }).from(schema.users)
    .where(and(
      eq(schema.users.id, userId),
      eq(schema.users.academiaId, academiaId),
      eq(schema.users.role, 'aluno'),
    )).limit(1);
  return row ?? null;
}

/** Cliente (id) vinculado a um login de aluno, dentro do tenant. */
export async function resolverClientePorAluno(
  user: FichaUser, alunoUserId: string,
): Promise<string | null> {
  const [row] = await db.select({ id: schema.clientes.id })
    .from(schema.clientes)
    .where(and(
      eq(schema.clientes.academiaId, user.academiaId),
      eq(schema.clientes.userId, alunoUserId),
    )).limit(1);
  return row?.id ?? null;
}

type ClienteFicha = NonNullable<Awaited<ReturnType<typeof getCliente>>>;

async function montarFicha(
  user: FichaUser,
  cliente: ClienteFicha,
  opcoes: { visao: 'treinador' | 'aluno'; podeFinanceiro: boolean },
) {
  const acad = user.academiaId;
  const alunoId = cliente.userId;

  const [login, personalNome, etapaResponsavelNome, prescricao] = await Promise.all([
    loginDoCliente(acad, alunoId),
    nomeDoUsuario(acad, cliente.personalId),
    nomeDoUsuario(acad, cliente.etapaResponsavelId),
    // Reaproveita a prescrição (dieta/cardio/avaliações/arquivos/feedbacks/
    // diário/notas). Para aluno, getPrescricao já exclui as notas.
    getPrescricao(user, cliente.id),
  ]);
  if (!prescricao) return null;

  const [anamneseRows, treinos, execucoes, transacoes, pedidos, grupos, desafios, nps, agenda] =
    await Promise.all([
      alunoId
        ? db.select().from(schema.anamneses).where(and(
            eq(schema.anamneses.academiaId, acad),
            eq(schema.anamneses.alunoId, alunoId),
          )).limit(1)
        : Promise.resolve([]),
      alunoId
        ? db.select({
            id: schema.treinos.id, nome: schema.treinos.nome,
            observacoes: schema.treinos.observacoes, ativo: schema.treinos.ativo,
            fase: schema.treinos.fase, diaSemana: schema.treinos.diaSemana,
            personalId: schema.treinos.personalId,
            createdAt: schema.treinos.createdAt,
          }).from(schema.treinos).where(and(
            eq(schema.treinos.academiaId, acad),
            eq(schema.treinos.alunoId, alunoId),
          )).orderBy(desc(schema.treinos.createdAt))
        : Promise.resolve([]),
      alunoId
        ? db.select({
            id: schema.execucoes.id, dataExecucao: schema.execucoes.dataExecucao,
            concluido: schema.execucoes.concluido, cargaReal: schema.execucoes.cargaReal,
            observacao: schema.execucoes.observacao, treinoNome: schema.treinos.nome,
            createdAt: schema.execucoes.createdAt,
          }).from(schema.execucoes)
            .innerJoin(schema.treinos, eq(schema.treinos.id, schema.execucoes.treinoId))
            .where(and(
              eq(schema.execucoes.academiaId, acad),
              eq(schema.execucoes.alunoId, alunoId),
            ))
            .orderBy(desc(schema.execucoes.dataExecucao), desc(schema.execucoes.createdAt))
            .limit(30)
        : Promise.resolve([]),
      opcoes.podeFinanceiro
        ? db.select().from(schema.transacoesFinanceiras).where(and(
            eq(schema.transacoesFinanceiras.academiaId, acad),
            eq(schema.transacoesFinanceiras.clienteId, cliente.id),
          )).orderBy(
            desc(schema.transacoesFinanceiras.vencimento),
            desc(schema.transacoesFinanceiras.createdAt),
          ).limit(50)
        : Promise.resolve([]),
      opcoes.podeFinanceiro && alunoId
        ? db.select({
            id: schema.pedidos.id, status: schema.pedidos.status,
            valorCentavos: schema.pedidos.valorCentavos,
            vigenciaInicio: schema.pedidos.vigenciaInicio,
            vigenciaFim: schema.pedidos.vigenciaFim,
            pagoEm: schema.pedidos.pagoEm, createdAt: schema.pedidos.createdAt,
            produtoNome: schema.produtos.nome,
          }).from(schema.pedidos)
            .innerJoin(schema.produtos, eq(schema.produtos.id, schema.pedidos.produtoId))
            .where(and(
              eq(schema.pedidos.academiaId, acad),
              eq(schema.pedidos.alunoId, alunoId),
            )).orderBy(desc(schema.pedidos.createdAt)).limit(20)
        : Promise.resolve([]),
      db.select({
        id: schema.grupos.id, nome: schema.grupos.nome,
        descricao: schema.grupos.descricao, ativo: schema.grupos.ativo,
        entrouEm: schema.grupoMembros.createdAt,
      }).from(schema.grupoMembros)
        .innerJoin(schema.grupos, eq(schema.grupos.id, schema.grupoMembros.grupoId))
        .where(and(
          eq(schema.grupoMembros.academiaId, acad),
          eq(schema.grupoMembros.clienteId, cliente.id),
          eq(schema.grupos.academiaId, acad),
        )).orderBy(asc(schema.grupos.nome)),
      db.select({
        id: schema.desafios.id, titulo: schema.desafios.titulo,
        inicio: schema.desafios.inicio, fim: schema.desafios.fim,
        ativo: schema.desafios.ativo, progresso: schema.desafioParticipantes.progresso,
        unidade: schema.desafios.unidade,
      }).from(schema.desafioParticipantes)
        .innerJoin(schema.desafios, eq(schema.desafios.id, schema.desafioParticipantes.desafioId))
        .where(and(
          eq(schema.desafioParticipantes.academiaId, acad),
          eq(schema.desafioParticipantes.clienteId, cliente.id),
          eq(schema.desafios.academiaId, acad),
        )).orderBy(desc(schema.desafios.createdAt)),
      db.select({
        id: schema.npsRespostas.id, nota: schema.npsRespostas.nota,
        comentario: schema.npsRespostas.comentario,
        createdAt: schema.npsRespostas.createdAt, pesquisaTitulo: schema.npsPesquisas.titulo,
      }).from(schema.npsRespostas)
        .innerJoin(schema.npsPesquisas, eq(schema.npsPesquisas.id, schema.npsRespostas.pesquisaId))
        .where(and(
          eq(schema.npsRespostas.academiaId, acad),
          eq(schema.npsRespostas.clienteId, cliente.id),
          eq(schema.npsPesquisas.academiaId, acad),
        )).orderBy(desc(schema.npsRespostas.createdAt)),
      db.select({
        id: schema.agendaEventos.id, titulo: schema.agendaEventos.titulo,
        data: schema.agendaEventos.data, horaInicio: schema.agendaEventos.horaInicio,
        local: schema.agendaEventos.local, status: schema.agendaParticipantes.status,
      }).from(schema.agendaParticipantes)
        .innerJoin(schema.agendaEventos, eq(schema.agendaEventos.id, schema.agendaParticipantes.eventoId))
        .where(and(
          eq(schema.agendaParticipantes.academiaId, acad),
          eq(schema.agendaParticipantes.clienteId, cliente.id),
          eq(schema.agendaEventos.academiaId, acad),
        )).orderBy(desc(schema.agendaEventos.data)).limit(20),
    ]);

  // Fase C: metas/hábitos + checks do cliente (streak derivado).
  const metasRows = await db.select().from(schema.metas)
    .where(and(
      eq(schema.metas.academiaId, acad),
      eq(schema.metas.clienteId, cliente.id),
    )).orderBy(desc(schema.metas.ativo), asc(schema.metas.createdAt));
  const metaIds = metasRows.map((m) => m.id);
  const checksRows = metaIds.length
    ? await db.select().from(schema.metaChecks)
        .where(and(
          eq(schema.metaChecks.academiaId, acad),
          eq(schema.metaChecks.clienteId, cliente.id),
        )).orderBy(desc(schema.metaChecks.data))
    : [];
  const hojeFicha = hojeISO();
  const metasFicha = metasRows.map((meta) => {
    const meus = checksRows.filter((c) => c.metaId === meta.id);
    const checkHoje = meus.find((c) => c.data === hojeFicha) ?? null;
    return {
      ...meta,
      tipoLabel: META_TIPO_LABEL[meta.tipo as keyof typeof META_TIPO_LABEL] ?? meta.tipo,
      feitoHoje: checkHoje?.feito === true,
      bateuAlvoHoje: checkHoje
        ? checkBateuAlvo(checkHoje.feito, checkHoje.valor, meta.alvo) : false,
      streak: streakChecks(meus.filter((c) => c.feito).map((c) => c.data), hojeFicha),
      totalChecks: meus.filter((c) => c.feito).length,
    };
  });
  const ultimoRegistroDiario = prescricao.diario[0]?.data ?? null;
  const adesaoFicha = {
    metas: metasFicha,
    metasAtivas: metasFicha.filter((m) => m.ativo),
    orientacoes: prescricao.orientacoes,
    resumo7d: resumoUltimos7Dias(prescricao.diario, hojeFicha),
    ultimoRegistro: ultimoRegistroDiario,
    ...statusAdesao(ultimoRegistroDiario, hojeFicha),
  };

  const vigente = treinoVigente(treinos);
  const exerciciosVigente = vigente
    ? await db.select({
        id: schema.treinoExercicios.id, series: schema.treinoExercicios.series,
        repeticoes: schema.treinoExercicios.repeticoes, carga: schema.treinoExercicios.carga,
        descansoSegundos: schema.treinoExercicios.descansoSegundos,
        ordem: schema.treinoExercicios.ordem, nome: schema.exercicios.nome,
        grupoMuscular: schema.exercicios.grupoMuscular,
      }).from(schema.treinoExercicios)
        .innerJoin(schema.exercicios, eq(schema.exercicios.id, schema.treinoExercicios.exercicioId))
        .where(and(
          eq(schema.treinoExercicios.treinoId, vigente.id),
          eq(schema.exercicios.academiaId, acad),
        )).orderBy(asc(schema.treinoExercicios.ordem))
    : [];

  const hoje = hojeISO();
  const transacoesComStatus = transacoes.map((t) => ({
    ...t, inadimplente: ehInadimplente(t, hoje),
  }));
  const vencidas = transacoesComStatus.filter((t) => t.inadimplente).length;
  const entregas = (cliente.entregas ?? []) as { tipo: EntregaTipo; concluida: boolean; concluidaEm: Date | null }[];
  const dietaVigente = planoVigente(prescricao.planosAlimentares);
  const cardioVigente = planoVigente(prescricao.planosCardio);
  const anamnese = anamneseRows[0] ?? null;

  const eventos: EventoTimeline[] = [
    ...execucoes.map((e) => ({
      tipo: 'execucao', data: e.dataExecucao,
      titulo: `Treino ${e.concluido ? 'concluído' : 'registrado'}: ${e.treinoNome}`,
      detalhe: e.observacao,
    })),
    ...treinos.map((t) => ({
      tipo: 'treino', data: iso(t.createdAt)!, titulo: `Treino prescrito: ${t.nome}`,
    })),
    ...(anamnese ? [{
      tipo: 'anamnese', data: iso(anamnese.updatedAt)!,
      titulo: 'Anamnese preenchida/atualizada',
    }] : []),
    ...prescricao.planosAlimentares.map((p) => ({
      tipo: 'dieta', data: iso(p.createdAt)!, titulo: `Plano alimentar: ${p.titulo}`,
    })),
    ...prescricao.planosCardio.map((p) => ({
      tipo: 'cardio', data: iso(p.createdAt)!, titulo: `Plano de cardio: ${p.titulo}`,
    })),
    ...prescricao.avaliacoes.map((a) => ({
      tipo: 'avaliacao', data: a.data,
      titulo: `Avaliação física${a.pesoKg ? ` — ${Number(a.pesoKg).toLocaleString('pt-BR')} kg` : ''}`,
      detalhe: a.observacoes,
    })),
    ...prescricao.arquivos.map((a) => ({
      tipo: 'arquivo', data: a.data ?? iso(a.createdAt)!,
      titulo: `${a.tipo === 'FOTO' ? 'Foto' : 'Exame'}: ${a.titulo}`,
    })),
    ...prescricao.diario.map((d) => ({
      tipo: 'diario', data: d.data, titulo: 'Registro no diário',
      detalhe: [
        d.refeicaoFeita ? 'refeição feita' : null,
        d.treinoFeito ? 'treino feito' : null,
        d.pesoKg ? `${Number(d.pesoKg).toLocaleString('pt-BR')} kg` : null,
        d.texto,
      ].filter(Boolean).join(' · ') || null,
    })),
    ...prescricao.feedbacks.map((f) => ({
      tipo: 'feedback', data: iso(f.createdAt)!,
      titulo: `Feedback (${f.autorTipo === 'aluno' ? 'aluno' : 'treinador'})`,
      detalhe: f.texto,
    })),
    ...entregas.filter((e) => e.concluida && e.concluidaEm).map((e) => ({
      tipo: 'entrega', data: iso(e.concluidaEm)!,
      titulo: `Entrega concluída: ${ENTREGA_LABEL[e.tipo] ?? e.tipo}`,
    })),
    ...(opcoes.podeFinanceiro ? transacoesComStatus.map((t) => ({
      tipo: 'financeiro',
      data: t.pagoEm ?? t.vencimento ?? iso(t.createdAt)!,
      titulo: `${t.descricao} — ${formatarCentavos(t.valorCentavos)} (${t.status.toLowerCase()})`,
    })) : []),
    ...(opcoes.podeFinanceiro ? pedidos.map((p) => ({
      tipo: 'pedido', data: iso(p.pagoEm ?? p.createdAt)!,
      titulo: `Pedido: ${p.produtoNome} — ${formatarCentavos(p.valorCentavos)} (${p.status.toLowerCase()})`,
    })) : []),
    ...agenda.map((a) => ({
      tipo: 'agenda', data: a.data, titulo: `Agenda: ${a.titulo}`,
      detalhe: a.local,
    })),
    ...nps.map((n) => ({
      tipo: 'nps', data: iso(n.createdAt)!,
      titulo: `NPS ${n.nota}/10 — ${n.pesquisaTitulo}`, detalhe: n.comentario,
    })),
  ];

  return {
    visao: opcoes.visao,
    cliente,
    login,
    personalNome,
    etapaResponsavelNome,
    anamnese,
    treinos,
    treinoVigente: vigente ? { ...vigente, exercicios: exerciciosVigente } : null,
    execucoes,
    frequencia: frequenciaExecucoes(execucoes, hoje),
    prescricao,
    dietaVigente,
    cardioVigente,
    podeFinanceiro: opcoes.podeFinanceiro,
    financeiro: opcoes.podeFinanceiro
      ? { transacoes: transacoesComStatus, pedidos, vencidas }
      : null,
    grupos, desafios, nps, agenda,
    adesao: adesaoFicha,
    operacao: await resumoOperacaoCliente(user, cliente.id),
    // Notas só na visão do treinador (getPrescricao já barra o aluno;
    // aqui a garantia é explícita no retorno).
    notas: opcoes.visao === 'treinador' ? prescricao.notas : [],
    timeline: ordenarTimeline(eventos, 50),
    alertas: [
      ...alertasFicha({
      temLogin: Boolean(alunoId),
      temAnamnese: Boolean(anamnese),
      temTreino: treinos.length > 0,
      temDietaAtiva: Boolean(dietaVigente),
      temAvaliacao: prescricao.avaliacoes.length > 0,
      entregasPendentes: entregas.filter((e) => !e.concluida).length,
      transacoesVencidas: opcoes.podeFinanceiro ? vencidas : null,
      }),
      ...(adesaoFicha.status === 'sumiu'
        ? [{
            codigo: 'adesao_sumiu', nivel: 'atencao' as const,
            texto: `Sem registrar no diário há ${adesaoFicha.diasSemRegistrar} dias — risco de churn.`,
          }]
        : adesaoFicha.status === 'atencao'
          ? [{
              codigo: 'adesao_atencao', nivel: 'info' as const,
              texto: `Sem registrar no diário há ${adesaoFicha.diasSemRegistrar} dias.`,
            }]
          : []),
    ],
  };
}

/**
 * Ficha completa para treinador (personal/admin). Null quando o cliente
 * não existe no tenant ou a regra mais restritiva barra o personal.
 */
export async function getFicha(user: FichaUser, clienteId: string) {
  if (user.role === 'aluno') return null;
  const cliente = await getCliente(user, clienteId);
  if (!cliente) return null;
  const login = await loginDoCliente(user.academiaId, cliente.userId);
  if (cliente.userId && !login) return null; // vínculo fora do tenant: fecha
  if (!podeVerFichaCompleta({
    role: user.role, userId: user.id,
    clientePersonalId: cliente.personalId,
    etapaResponsavelId: cliente.etapaResponsavelId,
    alunoPersonalId: cliente.userId ? (login?.personalId ?? null) : undefined,
  })) return null;
  const podeFinanceiro = user.role === 'admin'
    || await temPermissao(user, 'financeiro');
  return montarFicha(user, cliente, { visao: 'treinador', podeFinanceiro });
}

/**
 * Ficha do próprio aluno (somente leitura, resolve pelo login — nunca
 * recebe id). Sem cadastro CRM vinculado, devolve a metade que existe
 * (perfil/anamnese/treino/pedidos) com cliente=null.
 */
export async function getFichaAluno(user: FichaUser) {
  if (user.role !== 'aluno') return null;
  const clienteRow = await clienteDoAluno(user);
  if (clienteRow) {
    const entregas = await db.select().from(schema.clienteEntregas).where(and(
      eq(schema.clienteEntregas.academiaId, user.academiaId),
      eq(schema.clienteEntregas.clienteId, clienteRow.id),
    ));
    const ficha = await montarFicha(
      user,
      { ...clienteRow, entregas, etiquetas: [], etiquetaIds: [], entregasConcluidas: 0, entregasTotal: entregas.length } as ClienteFicha,
      { visao: 'aluno', podeFinanceiro: true },
    );
    if (ficha) return { ...ficha, semCadastroCrm: false };
  }
  // Sem CRM: só o que é do login (anamnese/treinos/execuções/pedidos).
  const acad = user.academiaId;
  const [login, anamneseRows, treinos, execucoes, pedidos] = await Promise.all([
    loginDoCliente(acad, user.id),
    db.select().from(schema.anamneses).where(and(
      eq(schema.anamneses.academiaId, acad), eq(schema.anamneses.alunoId, user.id),
    )).limit(1),
    db.select({
      id: schema.treinos.id, nome: schema.treinos.nome,
      observacoes: schema.treinos.observacoes, ativo: schema.treinos.ativo,
      fase: schema.treinos.fase, diaSemana: schema.treinos.diaSemana,
      personalId: schema.treinos.personalId,
      createdAt: schema.treinos.createdAt,
    }).from(schema.treinos).where(and(
      eq(schema.treinos.academiaId, acad), eq(schema.treinos.alunoId, user.id),
    )).orderBy(desc(schema.treinos.createdAt)),
    db.select({
      id: schema.execucoes.id, dataExecucao: schema.execucoes.dataExecucao,
      concluido: schema.execucoes.concluido, cargaReal: schema.execucoes.cargaReal,
      observacao: schema.execucoes.observacao, treinoNome: schema.treinos.nome,
      createdAt: schema.execucoes.createdAt,
    }).from(schema.execucoes)
      .innerJoin(schema.treinos, eq(schema.treinos.id, schema.execucoes.treinoId))
      .where(and(
        eq(schema.execucoes.academiaId, acad), eq(schema.execucoes.alunoId, user.id),
      )).orderBy(desc(schema.execucoes.dataExecucao)).limit(30),
    db.select({
      id: schema.pedidos.id, status: schema.pedidos.status,
      valorCentavos: schema.pedidos.valorCentavos,
      vigenciaInicio: schema.pedidos.vigenciaInicio, vigenciaFim: schema.pedidos.vigenciaFim,
      pagoEm: schema.pedidos.pagoEm, createdAt: schema.pedidos.createdAt,
      produtoNome: schema.produtos.nome,
    }).from(schema.pedidos)
      .innerJoin(schema.produtos, eq(schema.produtos.id, schema.pedidos.produtoId))
      .where(and(
        eq(schema.pedidos.academiaId, acad), eq(schema.pedidos.alunoId, user.id),
      )).orderBy(desc(schema.pedidos.createdAt)).limit(20),
  ]);
  const vigente = treinoVigente(treinos);
  const exerciciosVigente = vigente
    ? await db.select({
        id: schema.treinoExercicios.id, series: schema.treinoExercicios.series,
        repeticoes: schema.treinoExercicios.repeticoes, carga: schema.treinoExercicios.carga,
        descansoSegundos: schema.treinoExercicios.descansoSegundos,
        ordem: schema.treinoExercicios.ordem, nome: schema.exercicios.nome,
        grupoMuscular: schema.exercicios.grupoMuscular,
      }).from(schema.treinoExercicios)
        .innerJoin(schema.exercicios, eq(schema.exercicios.id, schema.treinoExercicios.exercicioId))
        .where(and(
          eq(schema.treinoExercicios.treinoId, vigente.id),
          eq(schema.exercicios.academiaId, acad),
        )).orderBy(asc(schema.treinoExercicios.ordem))
    : [];
  const anamnese = anamneseRows[0] ?? null;
  return {
    visao: 'aluno' as const,
    semCadastroCrm: true,
    cliente: null,
    login,
    personalNome: await nomeDoUsuario(acad, login?.personalId ?? null),
    etapaResponsavelNome: null,
    anamnese,
    treinos,
    treinoVigente: vigente ? { ...vigente, exercicios: exerciciosVigente } : null,
    execucoes,
    frequencia: frequenciaExecucoes(execucoes, hojeISO()),
    prescricao: null,
    dietaVigente: null,
    cardioVigente: null,
    podeFinanceiro: true,
    financeiro: { transacoes: [], pedidos, vencidas: 0 },
    grupos: [], desafios: [], nps: [], agenda: [], notas: [], adesao: null, operacao: null,
    timeline: ordenarTimeline([
      ...execucoes.map((e) => ({
        tipo: 'execucao', data: e.dataExecucao,
        titulo: `Treino ${e.concluido ? 'concluído' : 'registrado'}: ${e.treinoNome}`,
      })),
      ...pedidos.map((p) => ({
        tipo: 'pedido', data: iso(p.pagoEm ?? p.createdAt)!,
        titulo: `Pedido: ${p.produtoNome} — ${formatarCentavos(p.valorCentavos)} (${p.status.toLowerCase()})`,
      })),
    ], 50),
    alertas: alertasFicha({
      temLogin: true, temAnamnese: Boolean(anamnese), temTreino: treinos.length > 0,
      temDietaAtiva: false, temAvaliacao: false, entregasPendentes: 0,
      transacoesVencidas: 0,
    }),
  };
}
