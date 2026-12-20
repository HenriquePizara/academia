// Fase F (WebDiet — monetização extra): acesso ao banco.
// Loja da academia: vitrine do tenant (produtos/precos/cupons da Fase 1
// comercial), pedido interno do aluno SEM cobrança real (PENDENTE ->
// CONFIRMADO -> ENTREGUE pelo treinador, aviso in-app/push) e
// biblioteca de conteúdos/cursos liberados por aluno/plano (pago =
// pedido de acesso registrado, treinador confirma). White-label lê
// academia_configuracoes. Toda query filtra por academiaId; aluno só
// vê o próprio tenant e conteúdo liberado para ele (corpo/URL de
// conteúdo pago não liberado nunca sai daqui).
import { and, asc, desc, eq, inArray, isNull, or, sql as dsql } from 'drizzle-orm';
import { db, schema } from '../db/client';
import {
  buildPedidoExternalReference, calcularDescontoCentavos, motivoRecusaCupom,
  normalizarCodigoCupom, totalPedidoCentavos,
} from './comercial';
import { listarCupons, listarPedidos, listarProdutos } from './comercial-queries';
import { notificar, type NotificacaoTipo } from './notificar';
import { clienteVisivel, type PrescricaoUser } from './prescricao-queries';
import {
  alunoTemAcessoConteudo, ehVitrine, estoqueSuficiente, isPedidoInternoStatus,
  resolverMarca, temPedidoAcessoPendente, transicaoPedidoValida, urlHttpValida,
  validarConteudo, validarEstoque, validarQuantidade, type Marca,
} from './monetizacao';

export type MonetizacaoUser = PrescricaoUser & { nome?: string; email?: string };
type Dados = Record<string, unknown>;

const hoje = () => new Date().toISOString().slice(0, 10);

function exigirTreinador(user: MonetizacaoUser) {
  if (user.role === 'aluno') throw new Error('Acesso restrito a treinadores');
}

/** Avisa treinadores do tenant (personal do cliente, se houver). */
async function avisarTreinadores(
  academiaId: string, tipo: NotificacaoTipo, titulo: string, texto: string,
  link: string, refId: string, personalId?: string | null,
) {
  let ids: string[] = [];
  if (personalId) {
    const [p] = await db.select({ id: schema.users.id }).from(schema.users)
      .where(and(eq(schema.users.id, personalId),
        eq(schema.users.academiaId, academiaId), eq(schema.users.ativo, true)))
      .limit(1);
    if (p) ids = [p.id];
  }
  if (ids.length === 0) {
    const treinadores = await db.select({ id: schema.users.id }).from(schema.users)
      .where(and(eq(schema.users.academiaId, academiaId),
        eq(schema.users.ativo, true),
        or(eq(schema.users.role, 'personal'), eq(schema.users.role, 'admin'))))
      .limit(20);
    ids = treinadores.map((t) => t.id);
  }
  for (const id of ids) {
    try { await notificar(academiaId, id, tipo, titulo, texto, link, refId); }
    catch { /* aviso acessório: registro já gravado */ }
  }
}

// ------------------------------------------------------------ white-label
/** Marca efetiva (nome/logo/cor) do tenant para app/público/PDF. */
export async function getMarcaTenant(academiaId: string): Promise<Marca> {
  const [academia] = await db.select({ nome: schema.academias.nome })
    .from(schema.academias).where(eq(schema.academias.id, academiaId)).limit(1);
  const [config] = await db.select({
    nomeExibicao: schema.academiaConfiguracoes.nomeExibicao,
    logoUrl: schema.academiaConfiguracoes.logoUrl,
    corPrimaria: schema.academiaConfiguracoes.corPrimaria,
  }).from(schema.academiaConfiguracoes)
    .where(eq(schema.academiaConfiguracoes.academiaId, academiaId)).limit(1);
  return resolverMarca(config ?? null, academia?.nome ?? 'Academia');
}

// ------------------------------------------------------------------ loja
function produtoVitrine(p: Awaited<ReturnType<typeof listarProdutos>>[number]) {
  const preco = p.precos.length
    ? p.precos.reduce((a, b) => (a.valorCentavos <= b.valorCentavos ? a : b))
    : null;
  return {
    id: p.id, nome: p.nome, descricao: p.descricao, tipo: p.tipo,
    categoria: p.categoria, imagemUrl: p.imagemUrl, estoque: p.estoque,
    esgotado: p.estoque !== null && p.estoque <= 0,
    precoId: preco?.id ?? null, precoCentavos: preco?.valorCentavos ?? null,
  };
}

/** Vitrine da loja para o aluno + pedidos dele. Só o próprio tenant. */
export async function lojaAluno(user: MonetizacaoUser) {
  const produtos = (await listarProdutos(user.academiaId, true))
    .filter((p) => ehVitrine(p.tipo, p.vitrine) && p.precos.length > 0)
    .map(produtoVitrine);
  const meusPedidos = await db.select({
    id: schema.pedidos.id, status: schema.pedidos.status,
    quantidade: schema.pedidos.quantidade,
    valorCentavos: schema.pedidos.valorCentavos,
    descontoCentavos: schema.pedidos.descontoCentavos,
    observacao: schema.pedidos.observacao,
    createdAt: schema.pedidos.createdAt, updatedAt: schema.pedidos.updatedAt,
    produtoNome: schema.produtos.nome, produtoTipo: schema.produtos.tipo,
  }).from(schema.pedidos)
    .innerJoin(schema.produtos, eq(schema.produtos.id, schema.pedidos.produtoId))
    .where(and(eq(schema.pedidos.academiaId, user.academiaId),
      eq(schema.pedidos.alunoId, user.id),
      eq(schema.pedidos.origem, 'ALUNO')))
    .orderBy(desc(schema.pedidos.createdAt)).limit(50);
  return { produtos, meusPedidos, marca: await getMarcaTenant(user.academiaId) };
}

/**
 * Pedido interno do aluno na loja: registrado PENDENTE, sem cobrança
 * (Mercado Pago fora por decisão). Cupom da academia aplicado no
 * registro; estoque e uso do cupom só baixam na confirmação.
 * Produto de outro tenant/inativo/fora da vitrine é barrado.
 */
export async function pedirProdutoAluno(
  user: MonetizacaoUser,
  cliente: { id: string; nome: string; email: string | null; telefone: string | null; personalId: string | null },
  d: Dados,
) {
  const produtoId = typeof d.produtoId === 'string' ? d.produtoId : '';
  const quantidade = validarQuantidade(d.quantidade);
  const [produto] = await db.select().from(schema.produtos)
    .where(and(eq(schema.produtos.id, produtoId),
      eq(schema.produtos.academiaId, user.academiaId),
      eq(schema.produtos.status, 'ATIVO'))).limit(1);
  if (!produto || !ehVitrine(produto.tipo, produto.vitrine)) {
    throw new Error('Produto não encontrado na loja desta academia');
  }
  if (!estoqueSuficiente(produto.estoque, quantidade)) {
    throw new Error('Estoque insuficiente para essa quantidade');
  }
  const precos = await db.select().from(schema.precos)
    .where(and(eq(schema.precos.produtoId, produto.id),
      eq(schema.precos.academiaId, user.academiaId),
      eq(schema.precos.ativo, true)));
  const preco = precos.length
    ? precos.reduce((a, b) => (a.valorCentavos <= b.valorCentavos ? a : b))
    : null;
  if (!preco) throw new Error('Produto sem preço ativo');

  let cupom = null as typeof schema.cupons.$inferSelect | null;
  const codigo = typeof d.cupomCodigo === 'string' ? d.cupomCodigo.trim() : '';
  if (codigo) {
    const [row] = await db.select().from(schema.cupons)
      .where(and(eq(schema.cupons.academiaId, user.academiaId),
        eq(schema.cupons.codigo, normalizarCodigoCupom(codigo)))).limit(1);
    if (!row) throw new Error('Cupom não encontrado');
    const motivo = motivoRecusaCupom(row, produto.id, hoje());
    if (motivo) throw new Error(motivo);
    cupom = row;
  }

  const bruto = preco.valorCentavos * quantidade;
  const desconto = calcularDescontoCentavos(bruto, cupom);
  const observacao = typeof d.observacao === 'string' && d.observacao.trim()
    ? d.observacao.trim().slice(0, 500) : null;
  const [pedido] = await db.insert(schema.pedidos).values({
    academiaId: user.academiaId, produtoId: produto.id, precoId: preco.id,
    cupomId: cupom?.id ?? null, alunoId: user.id,
    compradorNome: cliente.nome,
    compradorEmail: (cliente.email ?? user.email ?? '').toLowerCase(),
    compradorTelefone: cliente.telefone, metodo: null,
    status: 'PENDENTE', origem: 'ALUNO', quantidade, observacao,
    valorBrutoCentavos: bruto, descontoCentavos: desconto,
    valorCentavos: totalPedidoCentavos(bruto, desconto),
    referenciaExterna: 'pendente',
  }).returning();
  const referencia = buildPedidoExternalReference(pedido.id);
  await db.update(schema.pedidos).set({ referenciaExterna: referencia })
    .where(eq(schema.pedidos.id, pedido.id));

  await avisarTreinadores(user.academiaId, 'LOJA', 'Novo pedido na loja',
    `${cliente.nome} pediu ${quantidade}× ${produto.nome} (aguardando confirmação, sem cobrança online).`,
    '/app/personal/produtos', pedido.id, cliente.personalId);
  return { pedido: { ...pedido, referenciaExterna: referencia }, produto };
}

/**
 * Treinador confirma/entrega/cancela pedido interno do tenant.
 * Confirmar baixa estoque e consome o cupom; cancelar um confirmado
 * devolve os dois. Pedido do checkout público (MP) não muda aqui.
 */
export async function atualizarStatusPedido(
  user: MonetizacaoUser, pedidoId: string, novoStatus: unknown,
) {
  exigirTreinador(user);
  if (!isPedidoInternoStatus(novoStatus)) throw new Error('Status de pedido inválido');
  const [pedido] = await db.select().from(schema.pedidos)
    .where(and(eq(schema.pedidos.id, pedidoId),
      eq(schema.pedidos.academiaId, user.academiaId))).limit(1);
  if (!pedido) return null;
  if (pedido.origem !== 'ALUNO') {
    throw new Error('Pedido da loja pública segue o fluxo de pagamento, não o interno');
  }
  if (!transicaoPedidoValida(pedido.status, novoStatus)) {
    throw new Error(`Pedido ${pedido.status} não pode virar ${novoStatus}`);
  }
  const [produto] = await db.select().from(schema.produtos)
    .where(eq(schema.produtos.id, pedido.produtoId)).limit(1);

  if (novoStatus === 'CONFIRMADO') {
    if (produto && !estoqueSuficiente(produto.estoque, pedido.quantidade)) {
      throw new Error('Estoque insuficiente para confirmar este pedido');
    }
    if (produto && produto.estoque !== null) {
      await db.update(schema.produtos)
        .set({ estoque: produto.estoque - pedido.quantidade, updatedAt: dsql`now()` })
        .where(eq(schema.produtos.id, produto.id));
    }
    if (pedido.cupomId) {
      await db.update(schema.cupons)
        .set({ usos: dsql`${schema.cupons.usos} + 1` })
        .where(eq(schema.cupons.id, pedido.cupomId));
    }
  }
  if (novoStatus === 'CANCELADO' && pedido.status === 'CONFIRMADO') {
    if (produto && produto.estoque !== null) {
      await db.update(schema.produtos)
        .set({ estoque: produto.estoque + pedido.quantidade, updatedAt: dsql`now()` })
        .where(eq(schema.produtos.id, produto.id));
    }
    if (pedido.cupomId) {
      await db.update(schema.cupons)
        .set({ usos: dsql`greatest(${schema.cupons.usos} - 1, 0)` })
        .where(eq(schema.cupons.id, pedido.cupomId));
    }
  }

  const [atualizado] = await db.update(schema.pedidos)
    .set({ status: novoStatus, updatedAt: dsql`now()` })
    .where(eq(schema.pedidos.id, pedido.id)).returning();

  if (pedido.alunoId) {
    const textos: Record<string, string> = {
      CONFIRMADO: 'foi confirmado pela academia. Combine a retirada/pagamento na recepção.',
      ENTREGUE: 'foi entregue. Bom treino!',
      CANCELADO: 'foi cancelado pela academia. Fale com seu personal se precisar.',
    };
    try {
      await notificar(user.academiaId, pedido.alunoId, 'LOJA',
        'Atualização do seu pedido',
        `Seu pedido de ${produto?.nome ?? 'produto'} ${textos[novoStatus] ?? ''}`,
        '/app/loja', pedido.id);
    } catch { /* aviso acessório */ }
  }
  return atualizado;
}

/** Ajuste rápido do produto da vitrine (estoque/status/categoria/foto). */
export async function atualizarProdutoLoja(
  user: MonetizacaoUser, produtoId: string, d: Dados,
) {
  exigirTreinador(user);
  const [produto] = await db.select().from(schema.produtos)
    .where(and(eq(schema.produtos.id, produtoId),
      eq(schema.produtos.academiaId, user.academiaId))).limit(1);
  if (!produto) return null;
  const patch: Record<string, unknown> = { updatedAt: dsql`now()` };
  if ('estoque' in d) patch.estoque = validarEstoque(d.estoque);
  if ('status' in d) {
    if (!['ATIVO', 'RASCUNHO', 'INATIVO'].includes(String(d.status))) {
      throw new Error('Status de produto inválido');
    }
    patch.status = d.status;
  }
  if ('vitrine' in d) patch.vitrine = d.vitrine === true || d.vitrine === 'true' || d.vitrine === 'on';
  if ('categoria' in d) {
    patch.categoria = typeof d.categoria === 'string' && d.categoria.trim()
      ? d.categoria.trim().slice(0, 80) : null;
  }
  if ('imagemUrl' in d) patch.imagemUrl = d.imagemUrl ? urlHttpValida(d.imagemUrl) : null;
  if ('nome' in d) {
    const nome = typeof d.nome === 'string' ? d.nome.trim() : '';
    if (nome.length < 2) throw new Error('Nome do produto é obrigatório');
    patch.nome = nome.slice(0, 255);
  }
  if ('descricao' in d) {
    patch.descricao = typeof d.descricao === 'string' && d.descricao.trim()
      ? d.descricao.trim().slice(0, 2000) : null;
  }
  const [row] = await db.update(schema.produtos).set(patch as any)
    .where(eq(schema.produtos.id, produto.id)).returning();
  return row;
}

/** Painel da loja do treinador: produtos, cupons, pedidos e resumo. */
export async function painelLoja(user: MonetizacaoUser) {
  exigirTreinador(user);
  const [produtos, cupons, pedidos] = await Promise.all([
    listarProdutos(user.academiaId),
    listarCupons(user.academiaId),
    listarPedidos(user.academiaId, 100),
  ]);
  const internos = pedidos.filter((p) => p.origem === 'ALUNO');
  return {
    produtos, cupons, pedidos,
    stats: {
      produtosVitrine: produtos.filter((p) => ehVitrine(p.tipo, p.vitrine) && p.status === 'ATIVO').length,
      pedidosPendentes: internos.filter((p) => p.status === 'PENDENTE').length,
      receitaConfirmadaCentavos: internos
        .filter((p) => p.status === 'CONFIRMADO' || p.status === 'ENTREGUE')
        .reduce((s, p) => s + p.valorCentavos, 0),
      semEstoque: produtos.filter((p) => p.estoque !== null && p.estoque <= 0).length,
    },
  };
}

// -------------------------------------------------------------- conteúdos
/** Planos (produtos) vigentes do aluno: pedido pago/confirmado no prazo. */
async function produtoIdsVigentesAluno(user: MonetizacaoUser): Promise<string[]> {
  const rows = await db.select({
    produtoId: schema.pedidos.produtoId, vigenciaFim: schema.pedidos.vigenciaFim,
  }).from(schema.pedidos)
    .where(and(eq(schema.pedidos.academiaId, user.academiaId),
      eq(schema.pedidos.alunoId, user.id),
      inArray(schema.pedidos.status, ['PAGO', 'CONFIRMADO', 'ENTREGUE'])));
  const h = hoje();
  return [...new Set(rows
    .filter((r) => !r.vigenciaFim || r.vigenciaFim >= h)
    .map((r) => r.produtoId))];
}

/**
 * Biblioteca de conteúdos do aluno: publicados do tenant; corpo/URL só
 * quando gratuito ou liberado (por aluno ou por plano vigente).
 */
export async function conteudosAluno(user: MonetizacaoUser, clienteId: string) {
  const conteudos = await db.select().from(schema.conteudos)
    .where(and(eq(schema.conteudos.academiaId, user.academiaId),
      eq(schema.conteudos.publicado, true)))
    .orderBy(asc(schema.conteudos.ordem), asc(schema.conteudos.titulo));
  const ids = conteudos.map((c) => c.id);
  const liberacoes = ids.length
    ? await db.select().from(schema.conteudoLiberacoes)
      .where(and(eq(schema.conteudoLiberacoes.academiaId, user.academiaId),
        inArray(schema.conteudoLiberacoes.conteudoId, ids),
        or(eq(schema.conteudoLiberacoes.clienteId, clienteId),
          isNull(schema.conteudoLiberacoes.clienteId))))
    : [];
  const vigentes = await produtoIdsVigentesAluno(user);
  const h = hoje();
  return conteudos.map((c) => {
    const libs = liberacoes.filter((l) => l.conteudoId === c.id);
    const acesso = alunoTemAcessoConteudo({
      precoCentavos: c.precoCentavos, clienteId,
      liberacoes: libs, produtoIdsVigentes: vigentes, hojeISO: h,
    });
    return {
      id: c.id, titulo: c.titulo, descricao: c.descricao, tipo: c.tipo,
      capaUrl: c.capaUrl, precoCentavos: c.precoCentavos,
      gratuito: c.precoCentavos <= 0, acesso,
      pedidoPendente: temPedidoAcessoPendente(libs, clienteId),
      corpo: acesso ? c.corpo : null,
      url: acesso ? c.url : null,
    };
  });
}

/**
 * Aluno pede acesso a conteúdo pago: vira liberação PENDENTE registrada
 * (sem cobrança real) e avisa o treinador. Idempotente enquanto pendente.
 */
export async function pedirAcessoConteudo(
  user: MonetizacaoUser,
  cliente: { id: string; nome: string; personalId: string | null },
  conteudoId: string,
) {
  const [conteudo] = await db.select().from(schema.conteudos)
    .where(and(eq(schema.conteudos.id, conteudoId),
      eq(schema.conteudos.academiaId, user.academiaId),
      eq(schema.conteudos.publicado, true))).limit(1);
  if (!conteudo) return null;
  if (conteudo.precoCentavos <= 0) throw new Error('Conteúdo gratuito já está liberado');
  const existentes = await db.select().from(schema.conteudoLiberacoes)
    .where(and(eq(schema.conteudoLiberacoes.academiaId, user.academiaId),
      eq(schema.conteudoLiberacoes.conteudoId, conteudo.id),
      eq(schema.conteudoLiberacoes.clienteId, cliente.id)));
  const vigentes = await produtoIdsVigentesAluno(user);
  const todas = await db.select().from(schema.conteudoLiberacoes)
    .where(and(eq(schema.conteudoLiberacoes.academiaId, user.academiaId),
      eq(schema.conteudoLiberacoes.conteudoId, conteudo.id),
      or(eq(schema.conteudoLiberacoes.clienteId, cliente.id),
        isNull(schema.conteudoLiberacoes.clienteId))));
  if (alunoTemAcessoConteudo({
    precoCentavos: conteudo.precoCentavos, clienteId: cliente.id,
    liberacoes: todas, produtoIdsVigentes: vigentes, hojeISO: hoje(),
  })) {
    throw new Error('Você já tem acesso a este conteúdo');
  }
  const pendente = existentes.find((l) => l.status === 'PENDENTE');
  if (pendente) return { liberacao: pendente, jaExistia: true };
  const [liberacao] = await db.insert(schema.conteudoLiberacoes).values({
    academiaId: user.academiaId, conteudoId: conteudo.id, clienteId: cliente.id,
    origem: 'PEDIDO', status: 'PENDENTE', precoCentavos: conteudo.precoCentavos,
  }).returning();
  await avisarTreinadores(user.academiaId, 'CONTEUDO', 'Pedido de acesso a conteúdo',
    `${cliente.nome} pediu acesso a "${conteudo.titulo}" (aguardando confirmação, sem cobrança online).`,
    '/app/personal/conteudos', liberacao.id, cliente.personalId);
  return { liberacao, jaExistia: false };
}

/** Painel de conteúdos do treinador: catálogo, liberações e alvos. */
export async function painelConteudos(user: MonetizacaoUser) {
  exigirTreinador(user);
  const conteudos = await db.select().from(schema.conteudos)
    .where(eq(schema.conteudos.academiaId, user.academiaId))
    .orderBy(asc(schema.conteudos.ordem), asc(schema.conteudos.titulo));
  const liberacoes = await db.select({
    id: schema.conteudoLiberacoes.id,
    conteudoId: schema.conteudoLiberacoes.conteudoId,
    clienteId: schema.conteudoLiberacoes.clienteId,
    produtoId: schema.conteudoLiberacoes.produtoId,
    origem: schema.conteudoLiberacoes.origem,
    status: schema.conteudoLiberacoes.status,
    precoCentavos: schema.conteudoLiberacoes.precoCentavos,
    validade: schema.conteudoLiberacoes.validade,
    createdAt: schema.conteudoLiberacoes.createdAt,
    conteudoTitulo: schema.conteudos.titulo,
    clienteNome: schema.clientes.nome,
    produtoNome: schema.produtos.nome,
  }).from(schema.conteudoLiberacoes)
    .innerJoin(schema.conteudos,
      eq(schema.conteudos.id, schema.conteudoLiberacoes.conteudoId))
    .leftJoin(schema.clientes,
      eq(schema.clientes.id, schema.conteudoLiberacoes.clienteId))
    .leftJoin(schema.produtos,
      eq(schema.produtos.id, schema.conteudoLiberacoes.produtoId))
    .where(eq(schema.conteudoLiberacoes.academiaId, user.academiaId))
    .orderBy(desc(schema.conteudoLiberacoes.createdAt)).limit(200);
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
  }).from(schema.clientes).where(and(...condicoes))
    .orderBy(asc(schema.clientes.nome)).limit(500);
  const planos = (await listarProdutos(user.academiaId, true))
    .filter((p) => p.tipo === 'PLANO' || p.tipo === 'EVENTO')
    .map((p) => ({ id: p.id, nome: p.nome, tipo: p.tipo }));
  return {
    conteudos, liberacoes, clientes, planos,
    stats: {
      total: conteudos.length,
      publicados: conteudos.filter((c) => c.publicado).length,
      pagos: conteudos.filter((c) => c.precoCentavos > 0).length,
      pedidosPendentes: liberacoes.filter((l) => l.status === 'PENDENTE').length,
      liberados: liberacoes.filter((l) => l.status === 'LIBERADO').length,
    },
  };
}

export async function criarConteudo(user: MonetizacaoUser, d: Dados) {
  exigirTreinador(user);
  const v = validarConteudo(d);
  const [row] = await db.insert(schema.conteudos).values({
    academiaId: user.academiaId, autorId: user.id, ...v,
  }).returning();
  return row;
}

export async function atualizarConteudo(
  user: MonetizacaoUser, conteudoId: string, d: Dados,
) {
  exigirTreinador(user);
  const [atual] = await db.select().from(schema.conteudos)
    .where(and(eq(schema.conteudos.id, conteudoId),
      eq(schema.conteudos.academiaId, user.academiaId))).limit(1);
  if (!atual) return null;
  const v = validarConteudo({
    titulo: d.titulo ?? atual.titulo,
    descricao: d.descricao ?? atual.descricao,
    tipo: d.tipo ?? atual.tipo,
    corpo: d.corpo ?? atual.corpo,
    url: d.url ?? atual.url,
    capaUrl: d.capaUrl ?? atual.capaUrl,
    precoCentavos: d.precoCentavos ?? atual.precoCentavos,
    publicado: d.publicado ?? atual.publicado,
    ordem: d.ordem ?? atual.ordem,
  });
  const [row] = await db.update(schema.conteudos)
    .set({ ...v, updatedAt: dsql`now()` })
    .where(eq(schema.conteudos.id, atual.id)).returning();
  return row;
}

export async function excluirConteudo(user: MonetizacaoUser, conteudoId: string) {
  exigirTreinador(user);
  const [row] = await db.delete(schema.conteudos)
    .where(and(eq(schema.conteudos.id, conteudoId),
      eq(schema.conteudos.academiaId, user.academiaId)))
    .returning({ id: schema.conteudos.id });
  return row ?? null;
}

/**
 * Treinador libera conteúdo para um aluno (cliente visível) ou para um
 * plano (produto do tenant). Duplicado vigente devolve o existente.
 */
export async function liberarConteudo(user: MonetizacaoUser, d: Dados) {
  exigirTreinador(user);
  const conteudoId = typeof d.conteudoId === 'string' ? d.conteudoId : '';
  const clienteId = typeof d.clienteId === 'string' && d.clienteId ? d.clienteId : null;
  const produtoId = typeof d.produtoId === 'string' && d.produtoId ? d.produtoId : null;
  if (Boolean(clienteId) === Boolean(produtoId)) {
    throw new Error('Informe um aluno OU um plano para liberar');
  }
  const [conteudo] = await db.select().from(schema.conteudos)
    .where(and(eq(schema.conteudos.id, conteudoId),
      eq(schema.conteudos.academiaId, user.academiaId))).limit(1);
  if (!conteudo) return null;
  let cliente: { userId: string | null } | null = null;
  if (clienteId) {
    cliente = await clienteVisivel(user, clienteId);
    if (!cliente) return null;
  }
  if (produtoId) {
    const [produto] = await db.select({ id: schema.produtos.id })
      .from(schema.produtos)
      .where(and(eq(schema.produtos.id, produtoId),
        eq(schema.produtos.academiaId, user.academiaId))).limit(1);
    if (!produto) return null;
  }
  const validade = typeof d.validade === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.validade)
    ? d.validade : null;
  const existentes = await db.select().from(schema.conteudoLiberacoes)
    .where(and(eq(schema.conteudoLiberacoes.academiaId, user.academiaId),
      eq(schema.conteudoLiberacoes.conteudoId, conteudo.id),
      clienteId
        ? eq(schema.conteudoLiberacoes.clienteId, clienteId)
        : eq(schema.conteudoLiberacoes.produtoId, produtoId!),
      eq(schema.conteudoLiberacoes.status, 'LIBERADO')));
  if (existentes.length) return { liberacao: existentes[0], jaExistia: true };
  const [liberacao] = await db.insert(schema.conteudoLiberacoes).values({
    academiaId: user.academiaId, conteudoId: conteudo.id,
    clienteId, produtoId, autorId: user.id,
    origem: produtoId ? 'PLANO' : 'MANUAL', status: 'LIBERADO',
    precoCentavos: conteudo.precoCentavos, validade,
  }).returning();
  if (cliente?.userId) {
    try {
      await notificar(user.academiaId, cliente.userId, 'CONTEUDO',
        'Novo conteúdo liberado',
        `"${conteudo.titulo}" já está disponível na sua biblioteca de conteúdos.`,
        '/app/conteudos', liberacao.id);
    } catch { /* aviso acessório */ }
  }
  return { liberacao, jaExistia: false };
}

/**
 * Confirma pedido de acesso pendente (LIBERADO), recusa ou revoga
 * (CANCELADO). Avisa o aluno quando libera.
 */
export async function decidirLiberacao(
  user: MonetizacaoUser, liberacaoId: string, decisao: unknown,
) {
  exigirTreinador(user);
  if (decisao !== 'LIBERADO' && decisao !== 'CANCELADO') {
    throw new Error('Decisão inválida');
  }
  const [lib] = await db.select().from(schema.conteudoLiberacoes)
    .where(and(eq(schema.conteudoLiberacoes.id, liberacaoId),
      eq(schema.conteudoLiberacoes.academiaId, user.academiaId))).limit(1);
  if (!lib) return null;
  if (lib.status === decisao) return lib;
  if (lib.status === 'CANCELADO') throw new Error('Liberação já cancelada');
  if (decisao === 'LIBERADO' && lib.status !== 'PENDENTE') {
    throw new Error('Só pedido pendente pode ser confirmado');
  }
  const [row] = await db.update(schema.conteudoLiberacoes)
    .set({ status: decisao, autorId: user.id, updatedAt: dsql`now()` })
    .where(eq(schema.conteudoLiberacoes.id, lib.id)).returning();
  if (decisao === 'LIBERADO' && lib.clienteId) {
    const [cliente] = await db.select({ userId: schema.clientes.userId })
      .from(schema.clientes).where(eq(schema.clientes.id, lib.clienteId)).limit(1);
    const [conteudo] = await db.select({ titulo: schema.conteudos.titulo })
      .from(schema.conteudos).where(eq(schema.conteudos.id, lib.conteudoId)).limit(1);
    if (cliente?.userId) {
      try {
        await notificar(user.academiaId, cliente.userId, 'CONTEUDO',
          'Acesso liberado',
          `"${conteudo?.titulo ?? 'Conteúdo'}" já está disponível na sua biblioteca de conteúdos.`,
          '/app/conteudos', lib.id);
      } catch { /* aviso acessório */ }
    }
  }
  return row;
}
