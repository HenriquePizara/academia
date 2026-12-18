// Fase 7 plataforma e IA — acesso ao banco. Toda query filtra por
// academiaId. Permissões granulares com padrão compatível (admin tudo,
// personal mantém o que tinha; configurações/integrações nascem do
// admin). Copiloto/relatórios leem dados reais das fases anteriores.
// Webhook: envio real só no teste manual do admin, com anti-SSRF
// (URL https pública + DNS resolvido conferido + sem redirect +
// timeout curto + HMAC). Eventos internos geram entrega PENDENTE
// registrada (sem worker de fila nesta fatia — declarado na tela).
// Chave de API: só hash no banco; valor completo aparece uma vez.
import { lookup } from 'node:dns/promises';
import { and, asc, desc, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { clienteDoAluno, type PrescricaoUser } from './prescricao-queries';
import { formatarCentavos } from './financeiro';
import {
  assinarPayload, calcularNps, CONFIG_PADRAO, diasAteAniversario,
  diasEntre, gerarChaveApi, gerarInsightsCopiloto, gerarSegredoWebhook,
  hashChaveApi, ipPrivado, isPermissao, mascararSegredo, PERMISSOES,
  resolverPermissoes, scoreChurn, totalEngajamento, validarConfig,
  validarNotaNps, validarWebhook, validarWebhookUrl,
  type ConfigTenant, type EngajamentoCliente, type Permissao,
  type PlataformaTipo,
} from './plataforma';

export type PlataformaUser = PrescricaoUser & { nome?: string };
type Dados = Record<string, any>;

export class ErroPlataforma extends Error {
  status: number;
  constructor(mensagem: string, status = 400) {
    super(mensagem);
    this.status = status;
  }
}
const semPermissao = (p: Permissao) =>
  new ErroPlataforma(`Sem permissão de ${p} nesta academia`, 403);

const hojeISO = () => new Date().toISOString().slice(0, 10);
const dataISO = (d: Date | string | null | undefined) =>
  !d ? null : (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

// ------------------------------------------------------------------
// Permissões
// ------------------------------------------------------------------
export async function permissoesDoUsuario(
  user: PlataformaUser,
): Promise<Record<Permissao, boolean>> {
  const linhas = await db.select({
    permissao: schema.usuarioPermissoes.permissao,
    concedido: schema.usuarioPermissoes.concedido,
  }).from(schema.usuarioPermissoes)
    .where(and(
      eq(schema.usuarioPermissoes.academiaId, user.academiaId),
      eq(schema.usuarioPermissoes.userId, user.id),
    ));
  return resolverPermissoes(user.role, linhas);
}

export async function temPermissao(user: PlataformaUser, permissao: Permissao) {
  if (user.role === 'admin') return true;
  const mapa = await permissoesDoUsuario(user);
  return mapa[permissao];
}

export async function exigirPermissao(user: PlataformaUser, permissao: Permissao) {
  if (!(await temPermissao(user, permissao))) throw semPermissao(permissao);
}

async function listarColaboradores(user: PlataformaUser) {
  const usuarios = await db.select({
    id: schema.users.id, nome: schema.users.nome,
    email: schema.users.email, role: schema.users.role,
    ativo: schema.users.ativo,
  }).from(schema.users)
    .where(eq(schema.users.academiaId, user.academiaId))
    .orderBy(asc(schema.users.role), asc(schema.users.nome));
  const linhas = await db.select().from(schema.usuarioPermissoes)
    .where(eq(schema.usuarioPermissoes.academiaId, user.academiaId));
  return usuarios.map((u) => ({
    ...u,
    permissoes: resolverPermissoes(
      u.role, linhas.filter((l) => l.userId === u.id),
    ),
  }));
}

async function definirPermissao(user: PlataformaUser, d: Dados) {
  if (user.role !== 'admin') {
    throw new ErroPlataforma('Só o admin gerencia permissões de colaboradores', 403);
  }
  if (!isPermissao(d.permissao)) throw new ErroPlataforma('Permissão inválida');
  const [alvo] = await db.select().from(schema.users)
    .where(and(
      eq(schema.users.id, String(d.userId ?? '')),
      eq(schema.users.academiaId, user.academiaId),
    )).limit(1);
  if (!alvo) return null;
  if (alvo.role === 'admin') {
    throw new ErroPlataforma('Admin tem todas as permissões e não é revogável');
  }
  if (alvo.role === 'aluno') {
    throw new ErroPlataforma('Permissões de gestão são para colaboradores (personal)');
  }
  const concedido = d.concedido === true || d.concedido === 'true' || d.concedido === 1;
  const [row] = await db.insert(schema.usuarioPermissoes).values({
    academiaId: user.academiaId, userId: alvo.id, permissao: d.permissao,
    concedido, atualizadoPorId: user.id,
  }).onConflictDoUpdate({
    target: [schema.usuarioPermissoes.userId, schema.usuarioPermissoes.permissao],
    set: { concedido, atualizadoPorId: user.id, updatedAt: new Date() },
  }).returning();
  return { ...row, userNome: alvo.nome };
}

// ------------------------------------------------------------------
// Configurações e modelos
// ------------------------------------------------------------------
function configDaLinha(row: any): ConfigTenant {
  if (!row) return { ...CONFIG_PADRAO };
  return {
    nomeExibicao: row.nomeExibicao ?? null,
    logoUrl: row.logoUrl ?? null,
    corPrimaria: row.corPrimaria ?? null,
    fusoHorario: row.fusoHorario ?? CONFIG_PADRAO.fusoHorario,
    moeda: row.moeda ?? 'BRL',
    diasAlertaVencimento: row.diasAlertaVencimento ?? 7,
    diasAlertaAniversario: row.diasAlertaAniversario ?? 7,
    modulos: { ...CONFIG_PADRAO.modulos, ...((row.modulos as object) ?? {}) },
  };
}

export async function getConfig(user: PlataformaUser): Promise<ConfigTenant> {
  const [row] = await db.select().from(schema.academiaConfiguracoes)
    .where(eq(schema.academiaConfiguracoes.academiaId, user.academiaId)).limit(1);
  return configDaLinha(row);
}

async function gravarConfig(user: PlataformaUser, config: ConfigTenant) {
  const [row] = await db.insert(schema.academiaConfiguracoes).values({
    academiaId: user.academiaId, ...config, atualizadoPorId: user.id,
  }).onConflictDoUpdate({
    target: schema.academiaConfiguracoes.academiaId,
    set: { ...config, atualizadoPorId: user.id, updatedAt: new Date() },
  }).returning();
  return configDaLinha(row);
}

// ------------------------------------------------------------------
// Chaves de API
// ------------------------------------------------------------------
const chavePublica = (c: any) => ({
  id: c.id, nome: c.nome, prefixo: c.prefixo, escopo: c.escopo,
  ultimoUsoEm: c.ultimoUsoEm, revogadaEm: c.revogadaEm, createdAt: c.createdAt,
});

async function criarChaveApi(user: PlataformaUser, d: Dados) {
  await exigirPermissao(user, 'integracoes');
  const nome = typeof d.nome === 'string' && d.nome.trim()
    ? d.nome.trim().slice(0, 120) : null;
  if (!nome) throw new ErroPlataforma('Nome da chave é obrigatório');
  const { chave, prefixo, hash } = gerarChaveApi();
  const [row] = await db.insert(schema.chavesApi).values({
    academiaId: user.academiaId, nome, prefixo, hash,
    escopo: 'leitura', criadaPorId: user.id,
  }).returning();
  // Valor completo só nesta resposta; no banco fica só o hash.
  return { ...chavePublica(row), chave, aviso: 'Guarde agora: a chave não aparece de novo.' };
}

/** Autentica uma chave de integração; devolve o tenant ou null. */
export async function autenticarChaveApi(chaveBruta: string | null) {
  if (!chaveBruta || !chaveBruta.startsWith('wb_live_')) return null;
  const [row] = await db.select().from(schema.chavesApi)
    .where(eq(schema.chavesApi.hash, hashChaveApi(chaveBruta.trim()))).limit(1);
  if (!row || row.revogadaEm) return null;
  await db.update(schema.chavesApi)
    .set({ ultimoUsoEm: new Date() })
    .where(eq(schema.chavesApi.id, row.id));
  return { academiaId: row.academiaId, escopo: row.escopo, chaveId: row.id };
}

/** Resumo de leitura da integração (sem e-mail/telefone de cliente). */
export async function resumoIntegracao(academiaId: string) {
  const [academia] = await db.select({
    id: schema.academias.id, nome: schema.academias.nome, slug: schema.academias.slug,
  }).from(schema.academias).where(eq(schema.academias.id, academiaId)).limit(1);
  if (!academia) return null;
  const clientes = await db.select({
    id: schema.clientes.id, nome: schema.clientes.nome,
    etapa: schema.clientes.etapa, createdAt: schema.clientes.createdAt,
  }).from(schema.clientes)
    .where(eq(schema.clientes.academiaId, academiaId))
    .orderBy(asc(schema.clientes.nome)).limit(500);
  const porEtapa: Record<string, number> = {};
  for (const c of clientes) porEtapa[c.etapa] = (porEtapa[c.etapa] ?? 0) + 1;
  return {
    academia,
    geradoEm: new Date().toISOString(),
    clientes: { total: clientes.length, porEtapa, lista: clientes },
  };
}

// ------------------------------------------------------------------
// Webhooks
// ------------------------------------------------------------------
const webhookPublico = (w: any) => ({
  id: w.id, nome: w.nome, url: w.url, eventos: w.eventos, ativo: w.ativo,
  segredoMascarado: mascararSegredo(w.segredo), createdAt: w.createdAt,
});

async function criarWebhook(user: PlataformaUser, d: Dados) {
  await exigirPermissao(user, 'integracoes');
  const validado = validarWebhook(d);
  if (!validado.ok) throw new ErroPlataforma(validado.erro);
  const segredo = gerarSegredoWebhook();
  const [row] = await db.insert(schema.webhooks).values({
    academiaId: user.academiaId, ...validado.dados, segredo,
    criadoPorId: user.id,
  }).returning();
  // Segredo completo só nesta resposta; depois só a máscara.
  return {
    ...webhookPublico(row), segredo,
    aviso: 'Guarde o segredo agora: ele assina o HMAC e não aparece de novo.',
  };
}

/**
 * Registra entrega PENDENTE para os webhooks ativos assinantes do
 * evento. Sem worker de fila nesta fatia: o envio real acontece no
 * teste manual; entregas pendentes ficam visíveis no log.
 */
export async function registrarEventoWebhook(
  academiaId: string, evento: string, payload: Record<string, any>,
) {
  const assinantes = await db.select().from(schema.webhooks)
    .where(and(
      eq(schema.webhooks.academiaId, academiaId),
      eq(schema.webhooks.ativo, true),
    ));
  const alvos = assinantes.filter(
    (w) => Array.isArray(w.eventos) && (w.eventos as string[]).includes(evento),
  );
  for (const w of alvos) {
    await db.insert(schema.webhookEntregas).values({
      academiaId, webhookId: w.id, evento, payload, status: 'PENDENTE',
    });
  }
  return alvos.length;
}

/**
 * Envio real do teste manual, com anti-SSRF em camadas: URL https
 * pública validada, DNS resolvido e todos os IPs conferidos como
 * públicos (anti-rebinding), redirect recusado, timeout de 5s,
 * corpo assinado com HMAC. O segredo nunca vai no corpo/log.
 */
async function testarWebhook(user: PlataformaUser, d: Dados) {
  await exigirPermissao(user, 'integracoes');
  const [w] = await db.select().from(schema.webhooks)
    .where(and(
      eq(schema.webhooks.id, String(d.webhookId ?? d.id ?? '')),
      eq(schema.webhooks.academiaId, user.academiaId),
    )).limit(1);
  if (!w) return null;
  const urlValida = validarWebhookUrl(w.url);
  if (!urlValida.ok) throw new ErroPlataforma(urlValida.erro);
  const payload = {
    evento: 'teste', academiaId: user.academiaId,
    enviadoEm: new Date().toISOString(),
    mensagem: 'Evento de teste da Academia WBMonster',
  };
  const corpo = JSON.stringify(payload);
  let status: 'ENVIADA' | 'FALHOU' = 'FALHOU';
  let httpStatus: number | null = null;
  let erro: string | null = null;
  try {
    const host = new URL(w.url).hostname;
    const enderecos = await lookup(host, { all: true });
    if (enderecos.length === 0 || enderecos.some((e) => ipPrivado(e.address))) {
      throw new Error('Destino resolve para IP privado/reservado (SSRF recusado)');
    }
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), 5000);
    try {
      const res = await fetch(w.url, {
        method: 'POST',
        redirect: 'manual',
        signal: controle.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Academia-Event': 'teste',
          'X-Academia-Signature': assinarPayload(w.segredo, corpo),
        },
        body: corpo,
      });
      httpStatus = res.status;
      if (res.status >= 300 && res.status < 400) {
        erro = 'Destino respondeu redirect (recusado por segurança)';
      } else if (res.ok) {
        status = 'ENVIADA';
      } else {
        erro = `Destino respondeu HTTP ${res.status}`;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    erro = e instanceof Error ? e.message : 'Falha no envio';
  }
  const [entrega] = await db.insert(schema.webhookEntregas).values({
    academiaId: user.academiaId, webhookId: w.id, evento: 'teste',
    payload, status, httpStatus, erro, tentativas: 1,
    enviadoEm: status === 'ENVIADA' ? new Date() : null,
  }).returning();
  return entrega;
}

// ------------------------------------------------------------------
// Relatórios, engajamento, churn, copiloto
// ------------------------------------------------------------------
async function clientesEscopo(user: PlataformaUser) {
  const condicoes = [eq(schema.clientes.academiaId, user.academiaId)];
  if (user.role === 'personal') {
    condicoes.push(or(
      eq(schema.clientes.personalId, user.id),
      isNull(schema.clientes.personalId),
      eq(schema.clientes.etapaResponsavelId, user.id),
    )!);
  }
  return db.select().from(schema.clientes)
    .where(and(...condicoes)).orderBy(asc(schema.clientes.nome));
}

export async function getRelatorios(user: PlataformaUser) {
  const acad = user.academiaId;
  const hoje = hojeISO();
  const config = await getConfig(user);
  const desde30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const clientes = await clientesEscopo(user);
  const clienteIds = clientes.map((c) => c.id);
  const userIds = clientes.map((c) => c.userId).filter(Boolean) as string[];

  const [transacoes, assinaturas, execucoes, diarios, feedbacks, presencas, treinos] =
    await Promise.all([
      db.select().from(schema.transacoesFinanceiras)
        .where(eq(schema.transacoesFinanceiras.academiaId, acad)).limit(1000),
      user.role === 'admin'
        ? db.select().from(schema.assinaturas)
          .where(eq(schema.assinaturas.academiaId, acad)).limit(100)
        : Promise.resolve([] as any[]),
      userIds.length
        ? db.select().from(schema.execucoes)
          .where(and(eq(schema.execucoes.academiaId, acad),
            inArray(schema.execucoes.alunoId, userIds))).limit(2000)
        : Promise.resolve([] as any[]),
      clienteIds.length
        ? db.select().from(schema.diarioRegistros)
          .where(and(eq(schema.diarioRegistros.academiaId, acad),
            inArray(schema.diarioRegistros.clienteId, clienteIds))).limit(2000)
        : Promise.resolve([] as any[]),
      clienteIds.length
        ? db.select().from(schema.feedbacks)
          .where(and(eq(schema.feedbacks.academiaId, acad),
            inArray(schema.feedbacks.clienteId, clienteIds))).limit(2000)
        : Promise.resolve([] as any[]),
      clienteIds.length
        ? db.select({
            clienteId: schema.agendaParticipantes.clienteId,
            status: schema.agendaParticipantes.status,
            data: schema.agendaEventos.data,
          }).from(schema.agendaParticipantes)
            .innerJoin(schema.agendaEventos,
              eq(schema.agendaParticipantes.eventoId, schema.agendaEventos.id))
            .where(and(eq(schema.agendaParticipantes.academiaId, acad),
              inArray(schema.agendaParticipantes.clienteId, clienteIds)))
            .limit(2000)
        : Promise.resolve([] as any[]),
      userIds.length
        ? db.select().from(schema.treinos)
          .where(and(eq(schema.treinos.academiaId, acad),
            inArray(schema.treinos.alunoId, userIds))).limit(1000)
        : Promise.resolve([] as any[]),
    ]);

  const noEscopo = new Set(clienteIds);
  const transacoesEscopo = transacoes.filter(
    (t) => user.role === 'admin' || (t.clienteId && noEscopo.has(t.clienteId)),
  );
  const pendentes = transacoesEscopo.filter(
    (t) => t.tipo === 'RECEITA' && t.status === 'PENDENTE' && t.vencimento,
  );
  const vencidas = pendentes.filter((t) => (t.vencimento as string) < hoje);
  const vencendo = pendentes.filter((t) => {
    const dias = diasEntre(hoje, t.vencimento as string);
    return dias >= 0 && dias <= config.diasAlertaVencimento;
  });
  const nomeCliente = new Map(clientes.map((c) => [c.id, c.nome]));
  const renovacao = {
    diasAlerta: config.diasAlertaVencimento,
    vencidas: vencidas.map((t) => ({
      id: t.id, clienteNome: t.clienteId ? nomeCliente.get(t.clienteId) : null,
      descricao: t.descricao, valorCentavos: t.valorCentavos,
      vencimento: t.vencimento, diasAtraso: diasEntre(t.vencimento as string, hoje),
    })),
    vencendo: vencendo.map((t) => ({
      id: t.id, clienteNome: t.clienteId ? nomeCliente.get(t.clienteId) : null,
      descricao: t.descricao, valorCentavos: t.valorCentavos,
      vencimento: t.vencimento, emDias: diasEntre(hoje, t.vencimento as string),
    })),
    assinaturas: assinaturas.map((a: any) => ({
      id: a.id, status: a.status, valorCentavos: a.valorCentavos,
      proximaCobranca: a.proximaCobranca,
    })),
    totalVencidoCentavos: vencidas.reduce((s, t) => s + t.valorCentavos, 0),
  };

  const inadimplentePorCliente = new Map<string, number>();
  for (const t of vencidas) {
    if (t.clienteId) {
      inadimplentePorCliente.set(
        t.clienteId, (inadimplentePorCliente.get(t.clienteId) ?? 0) + t.valorCentavos,
      );
    }
  }
  const ultimaData = (datas: (string | null)[]) =>
    datas.filter(Boolean).sort().at(-1) ?? null;

  const engajamento: (EngajamentoCliente & {
    total30d: number;
    churn: ReturnType<typeof scoreChurn>;
    temTreino: boolean;
    ultimoFeedback: string | null;
  })[] = clientes.map((c) => {
    const execs = execucoes.filter((e: any) => e.alunoId === c.userId);
    const diariosC = diarios.filter((x: any) => x.clienteId === c.id);
    const feedbacksC = feedbacks.filter((x: any) => x.clienteId === c.id);
    const presencasC = presencas.filter(
      (x: any) => x.clienteId === c.id && x.status === 'CONFIRMADO',
    );
    const ultima = ultimaData([
      ...execs.map((e: any) => dataISO(e.dataExecucao)),
      ...diariosC.map((x: any) => dataISO(x.data)),
      ...feedbacksC.map((x: any) => dataISO(x.createdAt)),
      ...presencasC.map((x: any) => dataISO(x.data)),
    ]);
    const base: EngajamentoCliente = {
      clienteId: c.id, nome: c.nome,
      execucoes30d: execs.filter((e: any) => (dataISO(e.dataExecucao) ?? '') >= desde30).length,
      diario30d: diariosC.filter((x: any) => (dataISO(x.data) ?? '') >= desde30).length,
      feedbacks30d: feedbacksC.filter((x: any) => (dataISO(x.createdAt) ?? '') >= desde30).length,
      presencas30d: presencasC.filter((x: any) => (dataISO(x.data) ?? '') >= desde30).length,
      diasSemAtividade: ultima ? diasEntre(ultima, hoje) : null,
      inadimplente: inadimplentePorCliente.has(c.id),
      valorInadimplenteCentavos: inadimplentePorCliente.get(c.id) ?? 0,
    };
    return {
      ...base,
      total30d: totalEngajamento(base),
      churn: scoreChurn(base),
      temTreino: treinos.some((t: any) => t.alunoId === c.userId),
      ultimoFeedback: ultimaData(feedbacksC.map((x: any) => dataISO(x.createdAt))),
    };
  }).sort((a, b) => b.churn.score - a.churn.score);

  const pesquisas = await db.select().from(schema.npsPesquisas)
    .where(eq(schema.npsPesquisas.academiaId, acad))
    .orderBy(desc(schema.npsPesquisas.createdAt)).limit(20);
  const respostas = pesquisas.length
    ? await db.select().from(schema.npsRespostas)
      .where(and(eq(schema.npsRespostas.academiaId, acad),
        inArray(schema.npsRespostas.pesquisaId, pesquisas.map((p) => p.id))))
      .orderBy(desc(schema.npsRespostas.createdAt)).limit(1000)
    : [];
  const nps = {
    pesquisas: pesquisas.map((p) => {
      const doEscopo = respostas.filter(
        (r) => r.pesquisaId === p.id
          && (user.role === 'admin' || noEscopo.has(r.clienteId)),
      );
      return {
        ...p,
        resumo: calcularNps(doEscopo.map((r) => r.nota)),
        comentarios: doEscopo.filter((r) => r.comentario).slice(0, 10).map((r) => ({
          clienteNome: nomeCliente.get(r.clienteId) ?? 'Cliente',
          nota: r.nota, comentario: r.comentario,
        })),
      };
    }),
    geral: calcularNps(respostas
      .filter((r) => user.role === 'admin' || noEscopo.has(r.clienteId))
      .map((r) => r.nota)),
  };

  const aniversariantes = clientes
    .map((c) => ({
      nome: c.nome,
      emDias: diasAteAniversario(dataISO(c.dataNascimento), hoje),
    }))
    .filter((a) => a.emDias !== null && a.emDias <= config.diasAlertaAniversario)
    .sort((a, b) => (a.emDias as number) - (b.emDias as number)) as
    { nome: string; emDias: number }[];

  const insights = gerarInsightsCopiloto({
    inadimplentes: {
      quantidade: vencidas.length,
      valorCentavos: renovacao.totalVencidoCentavos,
    },
    vencendoEmBreve: { quantidade: vencendo.length, dias: config.diasAlertaVencimento },
    aniversariantes,
    semTreinoRecente: engajamento
      .filter((e) => e.execucoes30d === 0
        && (e.diasSemAtividade === null || e.diasSemAtividade >= 14))
      .map((e) => ({ nome: e.nome, dias: e.diasSemAtividade })),
    semFeedbackRecente: engajamento
      .filter((e) => !e.ultimoFeedback || diasEntre(e.ultimoFeedback, hoje) >= 30)
      .map((e) => ({ nome: e.nome })),
    churnAlto: engajamento
      .filter((e) => e.churn.faixa === 'alto')
      .map((e) => ({ nome: e.nome, score: e.churn.score, motivos: e.churn.motivos })),
    preCadastrosParados: clientes.filter((c) => c.etapa === 'PRE_CADASTRO').length,
    nps: nps.geral,
    formatarValor: formatarCentavos,
  });

  return {
    geradoEm: new Date().toISOString(),
    config,
    renovacao,
    engajamento,
    churn: {
      alto: engajamento.filter((e) => e.churn.faixa === 'alto').length,
      medio: engajamento.filter((e) => e.churn.faixa === 'medio').length,
      baixo: engajamento.filter((e) => e.churn.faixa === 'baixo').length,
    },
    nps,
    aniversariantes,
    copiloto: {
      // Declarado na tela: análise automática determinística dos
      // dados do tenant, sem LLM e sem chave externa nesta fatia.
      tipo: 'analise_automatica_deterministica',
      llmConfigurado: false,
      insights,
    },
  };
}

// ------------------------------------------------------------------
// Bundle da tela + ações
// ------------------------------------------------------------------
export async function getPlataforma(user: PlataformaUser) {
  const permissoes = await permissoesDoUsuario(user);
  const acad = user.academiaId;
  const [config, modelos, chaves, webhooksRows, entregas] = await Promise.all([
    getConfig(user),
    permissoes.configuracoes
      ? db.select().from(schema.configuracaoModelos)
        .where(eq(schema.configuracaoModelos.academiaId, acad))
        .orderBy(asc(schema.configuracaoModelos.nome))
      : Promise.resolve([]),
    permissoes.integracoes
      ? db.select().from(schema.chavesApi)
        .where(eq(schema.chavesApi.academiaId, acad))
        .orderBy(desc(schema.chavesApi.createdAt)).limit(50)
      : Promise.resolve([]),
    permissoes.integracoes
      ? db.select().from(schema.webhooks)
        .where(eq(schema.webhooks.academiaId, acad))
        .orderBy(desc(schema.webhooks.createdAt)).limit(50)
      : Promise.resolve([]),
    permissoes.integracoes
      ? db.select().from(schema.webhookEntregas)
        .where(eq(schema.webhookEntregas.academiaId, acad))
        .orderBy(desc(schema.webhookEntregas.createdAt)).limit(50)
      : Promise.resolve([]),
  ]);
  return {
    permissoes,
    todasPermissoes: PERMISSOES,
    colaboradores: user.role === 'admin' ? await listarColaboradores(user) : [],
    config,
    modelosConfig: modelos,
    chavesApi: chaves.map(chavePublica),
    webhooks: webhooksRows.map(webhookPublico),
    entregas,
    relatorios: permissoes.relatorios ? await getRelatorios(user) : null,
  };
}

export async function criarPlataforma(
  user: PlataformaUser, tipo: PlataformaTipo, d: Dados,
): Promise<any> {
  if (user.role === 'aluno') {
    throw new ErroPlataforma('Aluno não gerencia a plataforma', 403);
  }
  const acad = user.academiaId;
  switch (tipo) {
    case 'definir_permissao':
      return definirPermissao(user, d);

    case 'salvar_config': {
      await exigirPermissao(user, 'configuracoes');
      const validado = validarConfig(d);
      if (!validado.ok) throw new ErroPlataforma(validado.erro);
      return gravarConfig(user, validado.dados);
    }

    case 'salvar_modelo_config': {
      await exigirPermissao(user, 'configuracoes');
      const nome = typeof d.nome === 'string' && d.nome.trim()
        ? d.nome.trim().slice(0, 120) : null;
      if (!nome) throw new ErroPlataforma('Nome do modelo é obrigatório');
      const config = d.config && typeof d.config === 'object'
        ? validarConfig(d.config)
        : { ok: true as const, dados: await getConfig(user) };
      if (!config.ok) throw new ErroPlataforma(config.erro);
      const [row] = await db.insert(schema.configuracaoModelos).values({
        academiaId: acad, nome,
        descricao: typeof d.descricao === 'string' ? d.descricao.slice(0, 500) : null,
        config: config.dados, autorId: user.id,
      }).onConflictDoUpdate({
        target: [schema.configuracaoModelos.academiaId, schema.configuracaoModelos.nome],
        set: { config: config.dados, updatedAt: new Date() },
      }).returning();
      return row;
    }

    case 'aplicar_modelo_config': {
      await exigirPermissao(user, 'configuracoes');
      const [modelo] = await db.select().from(schema.configuracaoModelos)
        .where(and(
          eq(schema.configuracaoModelos.id, String(d.modeloId ?? d.id ?? '')),
          eq(schema.configuracaoModelos.academiaId, acad),
        )).limit(1);
      if (!modelo) return null;
      const validado = validarConfig(modelo.config as Record<string, any>);
      if (!validado.ok) throw new ErroPlataforma(validado.erro);
      return gravarConfig(user, validado.dados);
    }

    case 'criar_chave_api':
      return criarChaveApi(user, d);

    case 'revogar_chave_api': {
      await exigirPermissao(user, 'integracoes');
      const [row] = await db.update(schema.chavesApi)
        .set({ revogadaEm: new Date() })
        .where(and(
          eq(schema.chavesApi.id, String(d.chaveId ?? d.id ?? '')),
          eq(schema.chavesApi.academiaId, acad),
          isNull(schema.chavesApi.revogadaEm),
        )).returning();
      return row ? chavePublica(row) : null;
    }

    case 'criar_webhook':
      return criarWebhook(user, d);

    case 'testar_webhook':
      return testarWebhook(user, d);

    case 'criar_pesquisa_nps': {
      await exigirPermissao(user, 'relatorios');
      const titulo = typeof d.titulo === 'string' && d.titulo.trim()
        ? d.titulo.trim().slice(0, 160) : null;
      if (!titulo) throw new ErroPlataforma('Título da pesquisa NPS é obrigatório');
      const pergunta = typeof d.pergunta === 'string' && d.pergunta.trim()
        ? d.pergunta.trim().slice(0, 255)
        : 'De 0 a 10, quanto você recomendaria nossa academia?';
      const [row] = await db.insert(schema.npsPesquisas).values({
        academiaId: acad, titulo, pergunta, ativa: true,
        inicio: d.inicio || hojeISO(), fim: d.fim || null,
        criadaPorId: user.id,
      }).returning();
      return row;
    }

    case 'encerrar_pesquisa_nps': {
      await exigirPermissao(user, 'relatorios');
      const [row] = await db.update(schema.npsPesquisas)
        .set({ ativa: false, updatedAt: new Date() })
        .where(and(
          eq(schema.npsPesquisas.id, String(d.pesquisaId ?? d.id ?? '')),
          eq(schema.npsPesquisas.academiaId, acad),
        )).returning();
      return row ?? null;
    }

    default:
      throw new ErroPlataforma('Tipo de plataforma inválido');
  }
}

export async function excluirPlataforma(
  user: PlataformaUser, tipo: string, registroId: string,
): Promise<boolean> {
  if (user.role === 'aluno') {
    throw new ErroPlataforma('Aluno não gerencia a plataforma', 403);
  }
  const acad = user.academiaId;
  if (tipo === 'modelo_config') {
    await exigirPermissao(user, 'configuracoes');
    const rows = await db.delete(schema.configuracaoModelos)
      .where(and(eq(schema.configuracaoModelos.id, registroId),
        eq(schema.configuracaoModelos.academiaId, acad))).returning();
    return rows.length > 0;
  }
  if (tipo === 'webhook') {
    await exigirPermissao(user, 'integracoes');
    const rows = await db.delete(schema.webhooks)
      .where(and(eq(schema.webhooks.id, registroId),
        eq(schema.webhooks.academiaId, acad))).returning();
    return rows.length > 0;
  }
  if (tipo === 'pesquisa_nps') {
    await exigirPermissao(user, 'relatorios');
    const rows = await db.delete(schema.npsPesquisas)
      .where(and(eq(schema.npsPesquisas.id, registroId),
        eq(schema.npsPesquisas.academiaId, acad))).returning();
    return rows.length > 0;
  }
  return false;
}

// ------------------------------------------------------------------
// NPS do aluno
// ------------------------------------------------------------------
export async function getNpsAluno(user: PlataformaUser) {
  const cliente = await clienteDoAluno(user);
  const hoje = hojeISO();
  const pesquisas = await db.select().from(schema.npsPesquisas)
    .where(and(
      eq(schema.npsPesquisas.academiaId, user.academiaId),
      eq(schema.npsPesquisas.ativa, true),
    )).orderBy(desc(schema.npsPesquisas.createdAt)).limit(10);
  const vigentes = pesquisas.filter((p) =>
    (!p.inicio || (dataISO(p.inicio) as string) <= hoje)
    && (!p.fim || (dataISO(p.fim) as string) >= hoje));
  let minhas: any[] = [];
  if (cliente && vigentes.length) {
    minhas = await db.select().from(schema.npsRespostas)
      .where(and(
        eq(schema.npsRespostas.academiaId, user.academiaId),
        eq(schema.npsRespostas.clienteId, cliente.id),
        inArray(schema.npsRespostas.pesquisaId, vigentes.map((p) => p.id)),
      ));
  }
  return {
    clienteId: cliente?.id ?? null,
    pesquisas: vigentes.map((p) => ({
      ...p,
      minhaResposta: minhas.find((r) => r.pesquisaId === p.id) ?? null,
    })),
  };
}

export async function responderNps(user: PlataformaUser, d: Dados) {
  if (user.role !== 'aluno') {
    throw new ErroPlataforma('Só o aluno responde a pesquisa NPS', 403);
  }
  const cliente = await clienteDoAluno(user);
  if (!cliente) {
    throw new ErroPlataforma('Seu login ainda não está vinculado a um cliente', 403);
  }
  const nota = validarNotaNps(d.nota);
  if (nota === null) throw new ErroPlataforma('Nota do NPS precisa ser de 0 a 10');
  const hoje = hojeISO();
  const [pesquisa] = await db.select().from(schema.npsPesquisas)
    .where(and(
      eq(schema.npsPesquisas.id, String(d.pesquisaId ?? '')),
      eq(schema.npsPesquisas.academiaId, user.academiaId),
      eq(schema.npsPesquisas.ativa, true),
    )).limit(1);
  if (!pesquisa) return null;
  if ((pesquisa.inicio && (dataISO(pesquisa.inicio) as string) > hoje)
    || (pesquisa.fim && (dataISO(pesquisa.fim) as string) < hoje)) {
    throw new ErroPlataforma('Pesquisa NPS fora do período');
  }
  const comentario = typeof d.comentario === 'string' && d.comentario.trim()
    ? d.comentario.trim().slice(0, 1000) : null;
  const [row] = await db.insert(schema.npsRespostas).values({
    academiaId: user.academiaId, pesquisaId: pesquisa.id,
    clienteId: cliente.id, userId: user.id, nota, comentario,
  }).onConflictDoUpdate({
    target: [schema.npsRespostas.pesquisaId, schema.npsRespostas.clienteId],
    set: { nota, comentario, updatedAt: new Date() },
  }).returning();
  // Evento interno: entrega PENDENTE registrada para assinantes.
  await registrarEventoWebhook(user.academiaId, 'nps.resposta', {
    evento: 'nps.resposta', pesquisaId: pesquisa.id,
    clienteId: cliente.id, nota, respondidoEm: new Date().toISOString(),
  });
  return row;
}
