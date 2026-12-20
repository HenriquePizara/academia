// Fase D (WebDiet — captação e retenção): acesso ao banco.
// Entrada pública resolve o tenant SÓ pelo slug (academia ativa) e
// nunca devolve dado de aluno; painel filtra por academiaId e pela
// visibilidade do CRM (admin = tenant; personal = dele/sem personal/
// etapa dele). WhatsApp é só link wa.me manual; push interno vai pelo
// notificar() existente, sempre por clique do treinador.
import { and, asc, desc, eq, gte, inArray, isNull, like, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { getAcademiaPorSlug, listarProdutos } from './comercial-queries';
import { ENTREGAS } from './clientes';
import { statusAdesao } from './adesao';
import { ehInadimplente } from './financeiro';
import { notificar } from './notificar';
import { clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import { parseHorario, textoLimpo } from './prescricao';
import {
  MODELOS_RETENCAO_PADRAO, RETENCAO_LABEL, RETENCAO_TEMPLATE_NOME,
  RETENCAO_TIPOS, agregarEstatisticas, diasParaAniversario,
  isRetencaoTipo, mensagemRetencao, slugValido, validarLeadExperimental,
  validarPreAvaliacao, type RetencaoTipo,
} from './captacao';

export type CaptacaoUser = PrescricaoUser & { nome?: string };
type Dados = Record<string, unknown>;

const hoje = () => new Date().toISOString().slice(0, 10);

function exigirTreinador(user: CaptacaoUser) {
  if (user.role === 'aluno') throw new Error('Acesso restrito a treinadores');
}

/** Avisa os treinadores do tenant (in-app + push) de captação nova. */
async function avisarTreinadores(academiaId: string, titulo: string, texto: string, refId: string) {
  const treinadores = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(
      eq(schema.users.academiaId, academiaId),
      eq(schema.users.ativo, true),
      or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin')),
    )).limit(20);
  for (const t of treinadores) {
    try {
      await notificar(academiaId, t.id, 'CAPTACAO', titulo, texto,
        '/app/personal/captacao', refId);
    } catch { /* aviso acessório: captação já gravada */ }
  }
}

// ------------------------------------------------------------ página pública
/**
 * Página pública da academia por slug: só apresentação + planos ativos
 * com preço. Nenhum dado de aluno/cliente sai daqui.
 */
export async function getPaginaPublica(slug: string) {
  if (!slugValido(slug)) return null;
  const academia = await getAcademiaPorSlug(slug);
  if (!academia) return null;
  const [config] = await db.select({
    nomeExibicao: schema.academiaConfiguracoes.nomeExibicao,
    logoUrl: schema.academiaConfiguracoes.logoUrl,
    corPrimaria: schema.academiaConfiguracoes.corPrimaria,
  }).from(schema.academiaConfiguracoes)
    .where(eq(schema.academiaConfiguracoes.academiaId, academia.id)).limit(1);
  const ativos = (await listarProdutos(academia.id, true))
    .filter((p) => p.precos.length > 0);
  const resumir = (p: (typeof ativos)[number]) => ({
    id: p.id, nome: p.nome, descricao: p.descricao, tipo: p.tipo,
    duracaoDias: p.duracaoDias, categoria: p.categoria,
    imagemUrl: p.imagemUrl, estoque: p.estoque,
    precoCentavos: Math.min(...p.precos.map((pr) => pr.valorCentavos)),
    recorrente: p.precos.some((pr) => pr.recorrente),
  });
  // Planos/eventos na seção de planos; suplementos/avulsos da vitrine
  // na seção da loja (Fase F). `produtos` segue sendo os planos.
  const produtos = ativos
    .filter((p) => p.tipo === 'PLANO' || p.tipo === 'EVENTO').map(resumir);
  const vitrine = ativos
    .filter((p) => p.vitrine && (p.tipo === 'SUPLEMENTO' || p.tipo === 'AVULSO'))
    .map(resumir);
  return {
    academia: {
      nome: config?.nomeExibicao?.trim() || academia.nome,
      slug: academia.slug,
      logoUrl: config?.logoUrl ?? null,
      corPrimaria: config?.corPrimaria ?? null,
    },
    produtos,
    vitrine,
  };
}

// -------------------------------------------------------- entrada pública
/** Pré-avaliação pelo link público. Null = slug inexistente/inativo. */
export async function registrarPreAvaliacao(slug: string, d: Dados) {
  if (!slugValido(slug)) return null;
  const academia = await getAcademiaPorSlug(slug);
  if (!academia) return null;
  const v = validarPreAvaliacao(d);
  const [row] = await db.insert(schema.preAvaliacoes).values({
    academiaId: academia.id, nome: v.nome, email: v.email,
    telefone: v.telefone, objetivo: v.objetivo,
    historicoTreino: v.historicoTreino, historicoSaude: v.historicoSaude,
    parq: v.parq, parqAlerta: v.parqAlerta,
  }).returning();
  await avisarTreinadores(academia.id, 'Nova pré-avaliação recebida',
    `${v.nome} respondeu a pré-avaliação${v.parqAlerta ? ' (PAR-Q com alerta)' : ''}.`,
    row.id);
  return row;
}

/**
 * Aula experimental pela página pública: gera o lead e, havendo data
 * preferida, também o agendamento interno (agenda da Fase 5). Sem
 * data, o horário preferido fica registrado no lead.
 */
export async function registrarLeadExperimental(slug: string, d: Dados) {
  if (!slugValido(slug)) return null;
  const academia = await getAcademiaPorSlug(slug);
  if (!academia) return null;
  const v = validarLeadExperimental(d, hoje());
  let agendaEventoId: string | null = null;
  if (v.dataPreferida) {
    const horaInicio = v.horarioPreferido ? parseHorario(v.horarioPreferido) : null;
    const [evento] = await db.insert(schema.agendaEventos).values({
      academiaId: academia.id, autorId: null,
      titulo: `Aula experimental — ${v.nome}`.slice(0, 160),
      descricao: [
        'Pedido pela página pública da academia.',
        v.telefone ? `WhatsApp: ${v.telefone}` : null,
        v.email ? `E-mail: ${v.email}` : null,
        v.horarioPreferido && !horaInicio ? `Horário preferido: ${v.horarioPreferido}` : null,
        v.mensagem,
      ].filter(Boolean).join('\n'),
      data: v.dataPreferida, horaInicio,
    }).returning({ id: schema.agendaEventos.id });
    agendaEventoId = evento.id;
  }
  const [row] = await db.insert(schema.leadsPublicos).values({
    academiaId: academia.id, agendaEventoId, nome: v.nome,
    email: v.email, telefone: v.telefone,
    horarioPreferido: v.horarioPreferido, dataPreferida: v.dataPreferida,
    mensagem: v.mensagem,
  }).returning();
  await avisarTreinadores(academia.id, 'Novo pedido de aula experimental',
    `${v.nome} pediu aula experimental${v.dataPreferida ? ` em ${v.dataPreferida.split('-').reverse().join('/')}` : ''}.`,
    row.id);
  return row;
}

// ------------------------------------------------------------ painel: listas
/** Pré-avaliações e leads do tenant + links públicos para compartilhar. */
export async function painelCaptacao(user: CaptacaoUser) {
  exigirTreinador(user);
  const [academia] = await db.select({ nome: schema.academias.nome, slug: schema.academias.slug })
    .from(schema.academias).where(eq(schema.academias.id, user.academiaId)).limit(1);
  const [preAvaliacoes, leads] = await Promise.all([
    db.select().from(schema.preAvaliacoes)
      .where(eq(schema.preAvaliacoes.academiaId, user.academiaId))
      .orderBy(desc(schema.preAvaliacoes.createdAt)).limit(100),
    db.select().from(schema.leadsPublicos)
      .where(eq(schema.leadsPublicos.academiaId, user.academiaId))
      .orderBy(desc(schema.leadsPublicos.createdAt)).limit(100),
  ]);
  return {
    academia: academia ?? null,
    links: academia ? {
      paginaPublica: `/a/${academia.slug}`,
      preAvaliacao: `/pre-avaliacao/${academia.slug}`,
    } : null,
    preAvaliacoes,
    leads,
    totais: {
      preNovas: preAvaliacoes.filter((p) => p.status === 'NOVO').length,
      preComAlerta: preAvaliacoes.filter((p) => p.status === 'NOVO' && p.parqAlerta).length,
      leadsNovos: leads.filter((l) => l.status === 'NOVO').length,
    },
  };
}

/**
 * Cliente do CRM a partir da captação: reaproveita cliente existente
 * com o mesmo e-mail no tenant; senão cria pré-cadastro com checklist
 * de entregas. Nunca cria login.
 */
async function clienteDaCaptacao(
  user: CaptacaoUser,
  dados: { nome: string; email: string | null; telefone: string | null; observacoes: string },
) {
  if (dados.email) {
    const [existente] = await db.select().from(schema.clientes)
      .where(and(
        eq(schema.clientes.academiaId, user.academiaId),
        eq(schema.clientes.email, dados.email),
      )).limit(1);
    if (existente) return { cliente: existente, reaproveitado: true };
  }
  const [cliente] = await db.insert(schema.clientes).values({
    academiaId: user.academiaId,
    personalId: user.role === 'personal' ? user.id : null,
    etapaResponsavelId: user.id,
    nome: dados.nome, email: dados.email, telefone: dados.telefone,
    observacoes: dados.observacoes, etapa: 'PRE_CADASTRO',
  }).returning();
  await db.insert(schema.clienteEntregas).values(
    ENTREGAS.map((tipo) => ({
      academiaId: user.academiaId, clienteId: cliente.id, tipo,
      responsavelId: user.id,
    })),
  ).onConflictDoNothing();
  return { cliente, reaproveitado: false };
}

/** Converte pré-avaliação em cliente/lead do CRM. Null fora do tenant. */
export async function converterPreAvaliacao(user: CaptacaoUser, id: string) {
  exigirTreinador(user);
  const [pre] = await db.select().from(schema.preAvaliacoes)
    .where(and(
      eq(schema.preAvaliacoes.id, id),
      eq(schema.preAvaliacoes.academiaId, user.academiaId),
    )).limit(1);
  if (!pre) return null;
  if (pre.clienteId) return { preAvaliacao: pre, clienteId: pre.clienteId, reaproveitado: true };
  const { cliente, reaproveitado } = await clienteDaCaptacao(user, {
    nome: pre.nome, email: pre.email, telefone: pre.telefone,
    observacoes: [
      'Origem: pré-avaliação pelo link público.',
      pre.objetivo ? `Objetivo: ${pre.objetivo}` : null,
      pre.historicoTreino ? `Histórico de treino: ${pre.historicoTreino}` : null,
      pre.historicoSaude ? `Histórico de saúde: ${pre.historicoSaude}` : null,
      pre.parqAlerta
        ? 'PAR-Q com alerta (algum "sim"): triagem — orientar avaliação médica antes de treinar forte.'
        : 'PAR-Q sem alerta (todos "não").',
    ].filter(Boolean).join('\n'),
  });
  const [atualizada] = await db.update(schema.preAvaliacoes)
    .set({ clienteId: cliente.id, status: 'CONVERTIDO', updatedAt: new Date() })
    .where(eq(schema.preAvaliacoes.id, pre.id)).returning();
  return { preAvaliacao: atualizada, clienteId: cliente.id, reaproveitado };
}

/** Converte lead de aula experimental em cliente/lead do CRM. */
export async function converterLead(user: CaptacaoUser, id: string) {
  exigirTreinador(user);
  const [lead] = await db.select().from(schema.leadsPublicos)
    .where(and(
      eq(schema.leadsPublicos.id, id),
      eq(schema.leadsPublicos.academiaId, user.academiaId),
    )).limit(1);
  if (!lead) return null;
  if (lead.clienteId) return { lead, clienteId: lead.clienteId, reaproveitado: true };
  const { cliente, reaproveitado } = await clienteDaCaptacao(user, {
    nome: lead.nome, email: lead.email, telefone: lead.telefone,
    observacoes: [
      'Origem: aula experimental pela página pública.',
      lead.dataPreferida ? `Data preferida: ${lead.dataPreferida.split('-').reverse().join('/')}` : null,
      lead.horarioPreferido ? `Horário preferido: ${lead.horarioPreferido}` : null,
      lead.mensagem ? `Mensagem: ${lead.mensagem}` : null,
    ].filter(Boolean).join('\n'),
  });
  // Participante do agendamento interno, quando ele existe.
  if (lead.agendaEventoId) {
    await db.insert(schema.agendaParticipantes).values({
      academiaId: user.academiaId, eventoId: lead.agendaEventoId,
      clienteId: cliente.id,
    }).onConflictDoNothing();
  }
  const [atualizado] = await db.update(schema.leadsPublicos)
    .set({ clienteId: cliente.id, status: 'CONVERTIDO', updatedAt: new Date() })
    .where(eq(schema.leadsPublicos.id, lead.id)).returning();
  return { lead: atualizado, clienteId: cliente.id, reaproveitado };
}

/** Descarta pré-avaliação ou lead (só do próprio tenant). */
export async function descartarCaptacao(
  user: CaptacaoUser, tipo: 'pre' | 'lead', id: string,
) {
  exigirTreinador(user);
  const tabela = tipo === 'pre' ? schema.preAvaliacoes : schema.leadsPublicos;
  const [row] = await db.update(tabela)
    .set({ status: 'DESCARTADO', updatedAt: new Date() })
    .where(and(eq(tabela.id, id), eq(tabela.academiaId, user.academiaId)))
    .returning({ id: tabela.id });
  return Boolean(row);
}

// ------------------------------------------------------- régua de retenção
async function modelosDoTenant(academiaId: string) {
  const templates = await db.select().from(schema.templatesMensagem)
    .where(and(
      eq(schema.templatesMensagem.academiaId, academiaId),
      inArray(schema.templatesMensagem.nome, Object.values(RETENCAO_TEMPLATE_NOME)),
    ));
  const porNome = new Map(templates.map((t) => [t.nome, t.texto]));
  return RETENCAO_TIPOS.map((tipo) => ({
    tipo,
    rotulo: RETENCAO_LABEL[tipo],
    texto: porNome.get(RETENCAO_TEMPLATE_NOME[tipo]) ?? MODELOS_RETENCAO_PADRAO[tipo],
    editado: porNome.has(RETENCAO_TEMPLATE_NOME[tipo]),
  }));
}

/** Salva modelo de retenção do tenant (upsert em templates_mensagem). */
export async function salvarModeloRetencao(
  user: CaptacaoUser, tipoBruto: unknown, textoBruto: unknown,
) {
  exigirTreinador(user);
  if (!isRetencaoTipo(tipoBruto)) throw new Error('Tipo de modelo inválido');
  const texto = textoLimpo(textoBruto, 2000);
  if (!texto) throw new Error('Texto do modelo é obrigatório');
  const nome = RETENCAO_TEMPLATE_NOME[tipoBruto];
  const [existente] = await db.select({ id: schema.templatesMensagem.id })
    .from(schema.templatesMensagem)
    .where(and(
      eq(schema.templatesMensagem.academiaId, user.academiaId),
      eq(schema.templatesMensagem.nome, nome),
    )).limit(1);
  if (existente) {
    await db.update(schema.templatesMensagem)
      .set({ texto, categoria: `retencao_${tipoBruto}`, ativo: true, updatedAt: new Date() })
      .where(eq(schema.templatesMensagem.id, existente.id));
  } else {
    await db.insert(schema.templatesMensagem).values({
      academiaId: user.academiaId, autorId: user.id, nome,
      categoria: `retencao_${tipoBruto}`, texto,
    });
  }
  return { tipo: tipoBruto, texto };
}

function condicaoClientesVisiveis(user: CaptacaoUser) {
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  return condicoes;
}

async function clientesVisiveis(user: CaptacaoUser) {
  return db.select().from(schema.clientes)
    .where(and(...condicaoClientesVisiveis(user)))
    .orderBy(asc(schema.clientes.nome));
}

/**
 * Régua de retenção: aniversariantes (hoje/7 dias), sumidos (risco da
 * Fase C) e inadimplentes (financeiro), cada item com texto pronto do
 * modelo + wa.me manual e indicação de app/push do aluno.
 */
export async function painelRetencao(user: CaptacaoUser) {
  exigirTreinador(user);
  const hojeISO = hoje();
  const [academia] = await db.select({ nome: schema.academias.nome })
    .from(schema.academias).where(eq(schema.academias.id, user.academiaId)).limit(1);
  const academiaNome = academia?.nome ?? 'Academia';
  const [clientes, modelos] = await Promise.all([
    clientesVisiveis(user), modelosDoTenant(user.academiaId),
  ]);
  const modeloDe = (tipo: RetencaoTipo) =>
    modelos.find((m) => m.tipo === tipo)?.texto ?? MODELOS_RETENCAO_PADRAO[tipo];
  const ids = clientes.map((c) => c.id);
  const userIds = clientes.map((c) => c.userId).filter((v): v is string => Boolean(v));
  const [diarios, transacoes, pushes] = ids.length
    ? await Promise.all([
        db.select({
          clienteId: schema.diarioRegistros.clienteId,
          data: schema.diarioRegistros.data,
        }).from(schema.diarioRegistros)
          .where(and(
            eq(schema.diarioRegistros.academiaId, user.academiaId),
            inArray(schema.diarioRegistros.clienteId, ids),
          )).orderBy(desc(schema.diarioRegistros.data)),
        db.select().from(schema.transacoesFinanceiras)
          .where(and(
            eq(schema.transacoesFinanceiras.academiaId, user.academiaId),
            inArray(schema.transacoesFinanceiras.clienteId, ids),
            eq(schema.transacoesFinanceiras.tipo, 'RECEITA'),
            eq(schema.transacoesFinanceiras.status, 'PENDENTE'),
          )).orderBy(asc(schema.transacoesFinanceiras.vencimento)),
        userIds.length
          ? db.select({ userId: schema.pushSubscriptions.userId })
              .from(schema.pushSubscriptions)
              .where(and(
                eq(schema.pushSubscriptions.academiaId, user.academiaId),
                inArray(schema.pushSubscriptions.userId, userIds),
              ))
          : Promise.resolve([]),
      ])
    : [[], [], []];
  const comPush = new Set(pushes.map((p) => p.userId));
  const ultimoRegistro = new Map<string, string>();
  for (const d of diarios) {
    if (!ultimoRegistro.has(d.clienteId)) ultimoRegistro.set(d.clienteId, d.data);
  }
  const base = (c: (typeof clientes)[number]) => ({
    clienteId: c.id, nome: c.nome, telefone: c.telefone,
    temLogin: Boolean(c.userId), temPush: c.userId ? comPush.has(c.userId) : false,
  });

  const aniversariantes = clientes
    .filter((c) => c.etapa !== 'INATIVO')
    .map((c) => ({ c, dias: diasParaAniversario(c.dataNascimento, hojeISO) }))
    .filter((x): x is { c: (typeof clientes)[number]; dias: number } =>
      x.dias !== null && x.dias <= 7)
    .sort((a, b) => a.dias - b.dias || a.c.nome.localeCompare(b.c.nome))
    .map(({ c, dias }) => ({
      ...base(c), tipo: 'aniversario' as RetencaoTipo,
      dataNascimento: c.dataNascimento, diasParaAniversario: dias,
      detalhe: dias === 0 ? 'Aniversário hoje' : `Aniversário em ${dias} dia(s)`,
      ...mensagemRetencao('aniversario', modeloDe('aniversario'),
        { nome: c.nome, academia: academiaNome, telefone: c.telefone }),
    }));

  const sumidos = clientes
    .filter((c) => c.etapa === 'EM_ATENDIMENTO' || c.etapa === 'EM_ACOMPANHAMENTO')
    .map((c) => {
      const ultimo = ultimoRegistro.get(c.id) ?? null;
      return { c, ultimo, ...statusAdesao(ultimo, hojeISO) };
    })
    .filter((x) => x.status === 'sumiu' || x.status === 'nunca' || x.status === 'atencao')
    .sort((a, b) => (b.diasSemRegistrar ?? 999) - (a.diasSemRegistrar ?? 999))
    .map(({ c, ultimo, status, diasSemRegistrar }) => ({
      ...base(c), tipo: 'retorno' as RetencaoTipo,
      ultimoRegistro: ultimo, status, diasSemRegistrar,
      detalhe: ultimo
        ? `Último registro há ${diasSemRegistrar} dia(s)`
        : 'Nunca registrou no diário',
      ...mensagemRetencao('retorno', modeloDe('retorno'), {
        nome: c.nome, academia: academiaNome, telefone: c.telefone,
        dias: diasSemRegistrar ?? 0,
      }),
    }));

  const inadimplentesPorCliente = new Map<string, typeof transacoes>();
  for (const t of transacoes) {
    if (!t.clienteId || !ehInadimplente(t, hojeISO)) continue;
    const lista = inadimplentesPorCliente.get(t.clienteId) ?? [];
    lista.push(t);
    inadimplentesPorCliente.set(t.clienteId, lista);
  }
  const inadimplentes = [...inadimplentesPorCliente.entries()]
    .map(([clienteId, lista]) => {
      const c = clientes.find((x) => x.id === clienteId)!;
      const valorCentavos = lista.reduce((s, t) => s + t.valorCentavos, 0);
      const vencimento = lista[0]?.vencimento ?? null;
      return {
        ...base(c), tipo: 'cobranca' as RetencaoTipo,
        quantidade: lista.length, valorCentavos, vencimento,
        detalhe: `${lista.length} cobrança(s) vencida(s)`,
        ...mensagemRetencao('cobranca', modeloDe('cobranca'), {
          nome: c.nome, academia: academiaNome, telefone: c.telefone,
          valorCentavos, vencimento,
        }),
      };
    })
    .sort((a, b) => b.valorCentavos - a.valorCentavos);

  return {
    hoje: hojeISO, modelos, aniversariantes, sumidos, inadimplentes,
    totais: {
      aniversariantes: aniversariantes.length,
      aniversariantesHoje: aniversariantes.filter((a) => a.diasParaAniversario === 0).length,
      sumidos: sumidos.filter((s) => s.status !== 'atencao').length,
      inadimplentes: inadimplentes.length,
      inadimplenciaCentavos: inadimplentes.reduce((s, i) => s + i.valorCentavos, 0),
    },
  };
}

/**
 * Push interno da régua (clique do treinador; aluno com login). Trava
 * anti-spam: 1 por tipo a cada 3 dias por aluno. WhatsApp NÃO é
 * enviado aqui — continua manual pelo link wa.me do painel.
 */
export async function enviarPushRetencao(
  user: CaptacaoUser, clienteId: string, tipoBruto: unknown,
) {
  exigirTreinador(user);
  if (!isRetencaoTipo(tipoBruto)) throw new Error('Tipo de mensagem inválido');
  const cliente = await clienteVisivel(user, clienteId);
  if (!cliente) return null;
  if (!cliente.userId) {
    throw new Error('Aluno sem login vinculado: push não tem para onde ir (use o WhatsApp manual)');
  }
  const titulo = `Retenção: ${RETENCAO_LABEL[tipoBruto]}`;
  const [ultimo] = await db.select({ createdAt: schema.notificacoes.createdAt })
    .from(schema.notificacoes)
    .where(and(
      eq(schema.notificacoes.academiaId, user.academiaId),
      eq(schema.notificacoes.userId, cliente.userId),
      eq(schema.notificacoes.tipo, 'RETENCAO'),
      eq(schema.notificacoes.referenciaId, cliente.id),
      like(schema.notificacoes.titulo, `${titulo}%`),
    )).orderBy(desc(schema.notificacoes.createdAt)).limit(1);
  if (ultimo && Date.now() - ultimo.createdAt.getTime() < 3 * 86_400_000) {
    return { enviado: false, motivo: 'Push deste tipo já enviado nos últimos 3 dias (anti-spam)' };
  }
  const [academia] = await db.select({ nome: schema.academias.nome })
    .from(schema.academias).where(eq(schema.academias.id, user.academiaId)).limit(1);
  const modelos = await modelosDoTenant(user.academiaId);
  const { texto } = mensagemRetencao(
    tipoBruto,
    modelos.find((m) => m.tipo === tipoBruto)?.texto,
    { nome: cliente.nome, academia: academia?.nome ?? 'Academia' },
  );
  await notificar(user.academiaId, cliente.userId, 'RETENCAO',
    titulo, texto, '/app/adesao', cliente.id);
  return { enviado: true, motivo: null };
}

// ------------------------------------------------------------- estatísticas
/** Estatísticas 30/90 dias do tenant (escopo de clientes visíveis). */
export async function estatisticasCaptacao(user: CaptacaoUser) {
  exigirTreinador(user);
  const hojeISO = hoje();
  const clientes = await clientesVisiveis(user);
  const ids = clientes.map((c) => c.id);
  const userIds = clientes.map((c) => c.userId).filter((v): v is string => Boolean(v));
  const corte90 = new Date(`${hojeISO}T12:00:00Z`);
  corte90.setUTCDate(corte90.getUTCDate() - 89);
  const corte90ISO = corte90.toISOString().slice(0, 10);
  const corte30 = new Date(`${hojeISO}T12:00:00Z`);
  corte30.setUTCDate(corte30.getUTCDate() - 29);
  const [diarios, transacoes, execucoes] = ids.length
    ? await Promise.all([
        db.select({
          clienteId: schema.diarioRegistros.clienteId,
          data: schema.diarioRegistros.data,
          treinoFeito: schema.diarioRegistros.treinoFeito,
        }).from(schema.diarioRegistros)
          .where(and(
            eq(schema.diarioRegistros.academiaId, user.academiaId),
            inArray(schema.diarioRegistros.clienteId, ids),
          )).orderBy(desc(schema.diarioRegistros.data)),
        db.select({
          tipo: schema.transacoesFinanceiras.tipo,
          status: schema.transacoesFinanceiras.status,
          valorCentavos: schema.transacoesFinanceiras.valorCentavos,
          vencimento: schema.transacoesFinanceiras.vencimento,
        }).from(schema.transacoesFinanceiras)
          .where(and(
            eq(schema.transacoesFinanceiras.academiaId, user.academiaId),
            inArray(schema.transacoesFinanceiras.clienteId, ids),
          )),
        userIds.length
          ? db.select({ id: schema.execucoes.id }).from(schema.execucoes)
              .where(and(
                eq(schema.execucoes.academiaId, user.academiaId),
                inArray(schema.execucoes.alunoId, userIds),
                eq(schema.execucoes.concluido, true),
                gte(schema.execucoes.dataExecucao, corte30.toISOString().slice(0, 10)),
              ))
          : Promise.resolve([]),
      ])
    : [[], [], []];
  const ultimoRegistro = new Map<string, string>();
  for (const d of diarios) {
    if (!ultimoRegistro.has(d.clienteId)) ultimoRegistro.set(d.clienteId, d.data);
  }
  return agregarEstatisticas({
    clientes: clientes.map((c) => ({
      etapa: c.etapa,
      createdAt: c.createdAt.toISOString(),
      ultimoRegistro: ultimoRegistro.get(c.id) ?? null,
    })),
    diario: diarios.filter((d) => d.data >= corte90ISO),
    transacoes,
    execucoes30d: execucoes.length,
    hojeISO,
  });
}
