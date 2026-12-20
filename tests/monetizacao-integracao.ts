// Integração Fase F (monetização extra) em PostgreSQL descartável.
// Uso: DATABASE_URL=<local descartável> npx tsx tests/monetizacao-integracao.ts
// Aplica todas as migrations num banco vazio e exercita loja da
// academia (vitrine/cupom/pedido interno/estoque), conteúdos pagos
// liberados por aluno/plano, white-label e isolamento tenant/papéis.
// NUNCA produção.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1/.test(url)) {
  console.error('DATABASE_URL precisa ser de um PostgreSQL local descartável');
  process.exit(2);
}

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const sql = postgres(url, { max: 1 });
const arquivos = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
console.log('migrations:', arquivos.join(', '));
for (const arquivo of arquivos) {
  for (const stmt of readFileSync(`drizzle/${arquivo}`, 'utf8').split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migration 0016 aplicada', arquivos.some((f) => f.startsWith('0016')));
const [totalTabelas] = await sql`
  select count(*)::int c from information_schema.tables where table_schema = 'public'`;
check('76 tabelas no total', totalTabelas.c === 76);

const hojeISO = new Date().toISOString().slice(0, 10);
const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const alunoA2 = await usuario(acadA.id, 'aluno2@a.com', 'João Souza', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const alunoB = await usuario(acadB.id, 'aluno@b.com', 'Aluno B', 'aluno');
async function cliente(academiaId: string, userId: string, nome: string, email: string, personalId: string) {
  const [row] = await sql`
    insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
    values (${academiaId}, ${userId}, ${personalId}, ${nome}, ${email}, 'EM_ACOMPANHAMENTO')
    returning id`;
  return row.id as string;
}
const clienteMaria = await cliente(acadA.id, alunoA, 'Maria Silva', 'maria@a.com', personalA);
const clienteJoao = await cliente(acadA.id, alunoA2, 'João Souza', 'joao@a.com', personalA);
const clienteB = await cliente(acadB.id, alunoB, 'Aluno B', 'b@b.com', personalB);

// White-label do tenant A
await sql`
  insert into academia_configuracoes (academia_id, nome_exibicao, logo_url, cor_primaria)
  values (${acadA.id}, 'Studio A', 'https://exemplo.com/logo-a.png', '#0A7EA4')`;

// Plano vigente da Maria (pedido PAGO) p/ liberação por plano
const [plano] = await sql`
  insert into produtos (academia_id, nome, tipo, status, duracao_dias)
  values (${acadA.id}, 'Plano Premium', 'PLANO', 'ATIVO', 30) returning id`;
await sql`insert into precos (academia_id, produto_id, valor_centavos) values (${acadA.id}, ${plano.id}, 19990)`;
await sql`
  insert into pedidos (academia_id, produto_id, aluno_id, comprador_nome, comprador_email,
    status, valor_bruto_centavos, valor_centavos, referencia_externa, vigencia_fim)
  values (${acadA.id}, ${plano.id}, ${alunoA}, 'Maria Silva', 'maria@a.com',
    'PAGO', 19990, 19990, 'pedido-plano-maria', ${hojeISO}::date + 20)`;
await sql.end();

const mq = await import('../src/lib/monetizacao-queries');
const cq = await import('../src/lib/comercial-queries');
const userA = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A' };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id, nome: 'Personal B' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id, email: 'aluno@a.com' };
const userAluno2 = { id: alunoA2, role: 'aluno' as const, academiaId: acadA.id, email: 'aluno2@a.com' };
const userAlunoB = { id: alunoB, role: 'aluno' as const, academiaId: acadB.id, email: 'aluno@b.com' };
const maria = { id: clienteMaria, nome: 'Maria Silva', email: 'maria@a.com', telefone: null, personalId: personalA };
const joao = { id: clienteJoao, nome: 'João Souza', email: 'joao@a.com', telefone: null, personalId: personalA };
const cliB = { id: clienteB, nome: 'Aluno B', email: 'b@b.com', telefone: null, personalId: personalB };

// White-label
const marcaA = await mq.getMarcaTenant(acadA.id);
check('marca tenant A', marcaA.nome === 'Studio A'
  && marcaA.logoUrl === 'https://exemplo.com/logo-a.png'
  && marcaA.corPrimaria === '#0A7EA4' && marcaA.inicial === 'S');
const marcaB = await mq.getMarcaTenant(acadB.id);
check('marca tenant B padrao', marcaB.nome === 'Academia B' && marcaB.corPrimaria === '#DC2626');

// Loja: suplemento com estoque/vitrine + cupom da academia
const { produto: whey } = await cq.criarProdutoComPreco({
  academiaId: acadA.id, nome: 'Whey 900g', descricao: 'Proteína', tipo: 'SUPLEMENTO',
  status: 'ATIVO', duracaoDias: 1, valorCentavos: 14990, parcelasMax: 1,
  recorrente: false, categoria: 'Whey', estoque: 5, vitrine: true,
  imagemUrl: 'https://exemplo.com/whey.png',
});
check('suplemento criado', whey.tipo === 'SUPLEMENTO' && whey.estoque === 5 && whey.vitrine);
const { produto: oculto } = await cq.criarProdutoComPreco({
  academiaId: acadA.id, nome: 'Interno', tipo: 'SUPLEMENTO', status: 'ATIVO',
  duracaoDias: 1, valorCentavos: 1000, parcelasMax: 1, recorrente: false, vitrine: false,
});
await cq.criarCupom({
  academiaId: acadA.id, codigo: 'aluno10', tipo: 'PERCENTUAL', valor: 10, produtoId: whey.id,
});

const loja = await mq.lojaAluno(userAluno);
check('vitrine aluno so tenant/vitrine',
  loja.produtos.length === 1 && loja.produtos[0].id === whey.id
  && loja.produtos[0].precoCentavos === 14990 && !loja.produtos[0].esgotado);
check('loja aluno marca', loja.marca.nome === 'Studio A');
check('loja outro tenant vazia', (await mq.lojaAluno(userAlunoB)).produtos.length === 0);

// Pedido interno com cupom: 2 x 14990 - 10% = 26982, PENDENTE sem cobranca
const pedido1 = await mq.pedirProdutoAluno(userAluno, maria,
  { produtoId: whey.id, quantidade: 2, cupomCodigo: 'ALUNO10', observacao: 'Retiro sexta' });
check('pedido interno registrado', pedido1.pedido.status === 'PENDENTE'
  && pedido1.pedido.origem === 'ALUNO' && pedido1.pedido.metodo === null
  && pedido1.pedido.valorBrutoCentavos === 29980
  && pedido1.pedido.descontoCentavos === 2998
  && pedido1.pedido.valorCentavos === 26982
  && pedido1.pedido.alunoId === alunoA);
let lancou = false;
try { await mq.pedirProdutoAluno(userAlunoB, cliB, { produtoId: whey.id, quantidade: 1 }); }
catch { lancou = true; }
check('pedido produto outro tenant barrado', lancou);
lancou = false;
try { await mq.pedirProdutoAluno(userAluno, maria, { produtoId: oculto.id, quantidade: 1 }); }
catch { lancou = true; }
check('pedido fora da vitrine barrado', lancou);
lancou = false;
try { await mq.pedirProdutoAluno(userAluno, maria, { produtoId: whey.id, quantidade: 99 }); }
catch { lancou = true; }
check('pedido sem estoque barrado', lancou);
lancou = false;
try {
  await mq.pedirProdutoAluno(userAluno, maria,
    { produtoId: whey.id, quantidade: 1, cupomCodigo: 'NAOEXISTE' });
} catch { lancou = true; }
check('cupom invalido barrado', lancou);

// Aviso ao treinador (notificacao LOJA)
const painel1 = await mq.painelLoja(userA);
check('painel loja pendente', painel1.stats.pedidosPendentes === 1
  && painel1.stats.produtosVitrine === 1);
check('painel loja outro tenant sem pedidos',
  (await mq.painelLoja(userB)).stats.pedidosPendentes === 0);

// Confirmar baixa estoque/cupom; entregar fecha; transicoes invalidas
lancou = false;
try { await mq.atualizarStatusPedido(userA, pedido1.pedido.id, 'ENTREGUE'); }
catch { lancou = true; }
check('pendente nao entrega direto', lancou);
check('confirmar outro tenant null',
  await mq.atualizarStatusPedido(userB, pedido1.pedido.id, 'CONFIRMADO') === null);
const confirmado = await mq.atualizarStatusPedido(userA, pedido1.pedido.id, 'CONFIRMADO');
check('pedido confirmado', confirmado?.status === 'CONFIRMADO');
const produtosDepois = await cq.listarProdutos(acadA.id);
check('estoque baixou na confirmacao',
  produtosDepois.find((p) => p.id === whey.id)?.estoque === 3);
const cuponsDepois = await cq.listarCupons(acadA.id);
check('cupom consumido na confirmacao', cuponsDepois[0]?.usos === 1);
const entregue = await mq.atualizarStatusPedido(userA, pedido1.pedido.id, 'ENTREGUE');
check('pedido entregue', entregue?.status === 'ENTREGUE');
lancou = false;
try { await mq.atualizarStatusPedido(userA, pedido1.pedido.id, 'CANCELADO'); }
catch { lancou = true; }
check('entregue nao cancela', lancou);

// Cancelar confirmado devolve estoque/cupom
const pedido2 = await mq.pedirProdutoAluno(userAluno2, joao,
  { produtoId: whey.id, quantidade: 1, cupomCodigo: 'ALUNO10' });
await mq.atualizarStatusPedido(userA, pedido2.pedido.id, 'CONFIRMADO');
await mq.atualizarStatusPedido(userA, pedido2.pedido.id, 'CANCELADO');
const produtosFinal = await cq.listarProdutos(acadA.id);
check('cancelar devolve estoque',
  produtosFinal.find((p) => p.id === whey.id)?.estoque === 3);
check('cancelar devolve cupom', (await cq.listarCupons(acadA.id))[0]?.usos === 1);
const lojaMaria = await mq.lojaAluno(userAluno);
check('meus pedidos maria', lojaMaria.meusPedidos.length === 1
  && lojaMaria.meusPedidos[0].status === 'ENTREGUE');
const painelFinal = await mq.painelLoja(userA);
check('receita confirmada painel', painelFinal.stats.receitaConfirmadaCentavos === 26982);

// Ajuste de vitrine/estoque pelo treinador
const ajustado = await mq.atualizarProdutoLoja(userA, whey.id, { estoque: 0 });
check('ajuste estoque zero', ajustado?.estoque === 0);
check('vitrine esgotado', (await mq.lojaAluno(userAluno)).produtos[0].esgotado);
check('ajuste outro tenant null',
  await mq.atualizarProdutoLoja(userB, whey.id, { estoque: 9 }) === null);
await mq.atualizarProdutoLoja(userA, whey.id, { estoque: 10 });

// Conteudos: gratuito, pago por pedido, pago por plano
const gratuito = await mq.criarConteudo(userA, {
  titulo: 'Guia inicial', tipo: 'TEXTO', corpo: 'Bem-vindo!', precoCentavos: 0, publicado: true,
});
const pago = await mq.criarConteudo(userA, {
  titulo: 'Curso de hipertrofia', tipo: 'VIDEO',
  url: 'https://video.exemplo/hipertrofia', precoCentavos: 4990, publicado: true,
});
const rascunho = await mq.criarConteudo(userA, {
  titulo: 'Rascunho secreto', tipo: 'TEXTO', corpo: 'segredo', precoCentavos: 0, publicado: false,
});
const conteudoPlano = await mq.criarConteudo(userA, {
  titulo: 'Só Premium', tipo: 'TEXTO', corpo: 'conteudo premium',
  precoCentavos: 2990, publicado: true,
});
check('conteudos criados', Boolean(gratuito.id && pago.id && rascunho.id));

const listaMaria = await mq.conteudosAluno(userAluno, clienteMaria);
check('aluno ve publicados do tenant', listaMaria.length === 3);
check('gratuito aberto', listaMaria.find((c) => c.id === gratuito.id)?.corpo === 'Bem-vindo!');
const pagoMaria = listaMaria.find((c) => c.id === pago.id);
check('pago bloqueado sem vazar url', Boolean(pagoMaria && !pagoMaria.acesso
  && pagoMaria.url === null && pagoMaria.corpo === null && !pagoMaria.pedidoPendente));
check('conteudos outro tenant vazios',
  (await mq.conteudosAluno(userAlunoB, clienteB)).length === 0);

// Liberacao por plano: Maria tem Premium vigente, Joao nao
await mq.liberarConteudo(userA, { conteudoId: conteudoPlano.id, produtoId: plano.id });
const listaMaria2 = await mq.conteudosAluno(userAluno, clienteMaria);
check('liberado por plano vigente',
  listaMaria2.find((c) => c.id === conteudoPlano.id)?.corpo === 'conteudo premium');
const listaJoao = await mq.conteudosAluno(userAluno2, clienteJoao);
check('sem plano nao acessa', listaJoao.find((c) => c.id === conteudoPlano.id)?.acesso === false);

// Pedido de acesso pago -> pendente -> treinador confirma
const pedidoAcesso = await mq.pedirAcessoConteudo(userAluno, maria, pago.id);
check('pedido acesso pendente', Boolean(pedidoAcesso
  && pedidoAcesso.liberacao.status === 'PENDENTE'
  && pedidoAcesso.liberacao.precoCentavos === 4990 && !pedidoAcesso.jaExistia));
const pedidoAcesso2 = await mq.pedirAcessoConteudo(userAluno, maria, pago.id);
check('pedido acesso idempotente', Boolean(pedidoAcesso2?.jaExistia));
check('pendente aparece p aluno',
  (await mq.conteudosAluno(userAluno, clienteMaria))
    .find((c) => c.id === pago.id)?.pedidoPendente === true);
check('pedido acesso outro tenant null',
  await mq.pedirAcessoConteudo(userAlunoB, cliB, pago.id) === null);
const painelC = await mq.painelConteudos(userA);
check('painel conteudos pendente', painelC.stats.pedidosPendentes === 1
  && painelC.stats.publicados === 3 && painelC.planos.length === 1);
check('painel conteudos outro tenant vazio',
  (await mq.painelConteudos(userB)).conteudos.length === 0);
check('decidir outro tenant null',
  await mq.decidirLiberacao(userB, pedidoAcesso!.liberacao.id, 'LIBERADO') === null);
const liberado = await mq.decidirLiberacao(userA, pedidoAcesso!.liberacao.id, 'LIBERADO');
check('acesso confirmado', liberado?.status === 'LIBERADO');
check('pago liberado expoe url',
  (await mq.conteudosAluno(userAluno, clienteMaria))
    .find((c) => c.id === pago.id)?.url === 'https://video.exemplo/hipertrofia');
check('joao segue sem acesso pago',
  (await mq.conteudosAluno(userAluno2, clienteJoao))
    .find((c) => c.id === pago.id)?.acesso === false);
lancou = false;
try { await mq.pedirAcessoConteudo(userAluno, maria, pago.id); } catch { lancou = true; }
check('pedir de novo com acesso lanca', lancou);

// Liberacao manual por aluno + revogar
const manual = await mq.liberarConteudo(userA, { conteudoId: pago.id, clienteId: clienteJoao });
check('liberacao manual aluno', Boolean(manual && !manual.jaExistia
  && manual.liberacao.origem === 'MANUAL'));
const manual2 = await mq.liberarConteudo(userA, { conteudoId: pago.id, clienteId: clienteJoao });
check('liberacao manual idempotente', Boolean(manual2?.jaExistia));
check('joao acessa apos manual',
  (await mq.conteudosAluno(userAluno2, clienteJoao))
    .find((c) => c.id === pago.id)?.acesso === true);
await mq.decidirLiberacao(userA, manual!.liberacao.id, 'CANCELADO');
check('revogar tira acesso',
  (await mq.conteudosAluno(userAluno2, clienteJoao))
    .find((c) => c.id === pago.id)?.acesso === false);
check('liberar cliente outro tenant null',
  await mq.liberarConteudo(userB, { conteudoId: pago.id, clienteId: clienteJoao }) === null);
lancou = false;
try { await mq.criarConteudo(userAluno, { titulo: 'X y', tipo: 'TEXTO', corpo: 'a' }); }
catch { lancou = true; }
check('aluno nao cria conteudo', lancou);
lancou = false;
try { await mq.painelLoja(userAluno); } catch { lancou = true; }
check('aluno nao ve painel loja', lancou);

// Pagina publica: planos x vitrine + marca
const captacao = await import('../src/lib/captacao-queries');
const pagina = await captacao.getPaginaPublica('acad-a');
check('pagina publica planos', Boolean(pagina && pagina.produtos.length === 1
  && pagina.produtos[0].nome === 'Plano Premium'));
check('pagina publica vitrine', Boolean(pagina && pagina.vitrine.length === 1
  && pagina.vitrine[0].nome === 'Whey 900g'));
check('pagina publica marca', Boolean(pagina && pagina.academia.nome === 'Studio A'
  && pagina.academia.corPrimaria === '#0A7EA4'));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
