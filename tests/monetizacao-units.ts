// Uso: npx tsx tests/monetizacao-units.ts
import {
  COR_PADRAO, ajustarCor, alunoTemAcessoConteudo, corValida, ehVitrine,
  estoqueSuficiente, estiloMarca, isConteudoTipo, isPedidoInternoStatus,
  liberacaoVigente, resolverMarca, temPedidoAcessoPendente,
  transicaoPedidoValida, urlHttpValida, validarConteudo, validarEstoque,
  validarQuantidade,
} from '../src/lib/monetizacao';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}
function lanca(nome: string, fn: () => unknown) {
  let ok = false;
  try { fn(); } catch { ok = true; }
  check(nome, ok);
}

// Vitrine / pedido interno
check('suplemento vitrine', ehVitrine('SUPLEMENTO', true));
check('avulso vitrine', ehVitrine('AVULSO', true));
check('plano nao eh vitrine', !ehVitrine('PLANO', true));
check('fora da vitrine', !ehVitrine('SUPLEMENTO', false));
check('transicao pendente-confirma', transicaoPedidoValida('PENDENTE', 'CONFIRMADO'));
check('transicao pendente-cancela', transicaoPedidoValida('PENDENTE', 'CANCELADO'));
check('transicao confirmado-entrega', transicaoPedidoValida('CONFIRMADO', 'ENTREGUE'));
check('transicao confirmado-cancela', transicaoPedidoValida('CONFIRMADO', 'CANCELADO'));
check('entregue final', !transicaoPedidoValida('ENTREGUE', 'CANCELADO'));
check('pago mp nao muda', !transicaoPedidoValida('PAGO', 'ENTREGUE'));
check('pendente nao entrega direto', !transicaoPedidoValida('PENDENTE', 'ENTREGUE'));
check('mesmo status nao transiciona', !transicaoPedidoValida('PENDENTE', 'PENDENTE'));
check('status interno valido', isPedidoInternoStatus('CONFIRMADO') && !isPedidoInternoStatus('PAGO'));
check('quantidade padrao', validarQuantidade(undefined) === 1);
check('quantidade valida', validarQuantidade('3') === 3);
lanca('quantidade zero lanca', () => validarQuantidade(0));
lanca('quantidade fracionada lanca', () => validarQuantidade(1.5));
lanca('quantidade gigante lanca', () => validarQuantidade(100));
check('estoque null sem controle', estoqueSuficiente(null, 99));
check('estoque suficiente', estoqueSuficiente(5, 5) && !estoqueSuficiente(4, 5));
check('estoque vazio vira null', validarEstoque('') === null && validarEstoque(null) === null);
check('estoque zero valido', validarEstoque(0) === 0);
lanca('estoque negativo lanca', () => validarEstoque(-1));
check('url https valida', urlHttpValida('https://exemplo.com/x.png') !== null);
lanca('url javascript lanca', () => urlHttpValida('javascript:alert(1)'));
lanca('url invalida lanca', () => urlHttpValida('nao-e-url'));

// Conteúdo
check('tipo conteudo', isConteudoTipo('VIDEO') && !isConteudoTipo('PDF'));
const texto = validarConteudo({ titulo: ' Guia ', tipo: 'TEXTO', corpo: 'conteúdo', precoCentavos: 0 });
check('conteudo texto gratuito', texto.titulo === 'Guia' && texto.precoCentavos === 0 && !texto.publicado);
const video = validarConteudo({
  titulo: 'Aula', tipo: 'VIDEO', url: 'https://video.exemplo/aula',
  precoCentavos: 4990, publicado: true,
});
check('conteudo video pago publicado', video.precoCentavos === 4990 && video.publicado);
lanca('texto sem corpo lanca', () => validarConteudo({ titulo: 'X y', tipo: 'TEXTO' }));
lanca('video sem url lanca', () => validarConteudo({ titulo: 'X y', tipo: 'VIDEO' }));
lanca('preco negativo lanca', () =>
  validarConteudo({ titulo: 'X y', tipo: 'TEXTO', corpo: 'a', precoCentavos: -1 }));
lanca('titulo curto lanca', () => validarConteudo({ titulo: 'x', tipo: 'TEXTO', corpo: 'a' }));

const HOJE = '2026-12-19';
check('liberacao vigente', liberacaoVigente(
  { status: 'LIBERADO', validade: null, clienteId: 'c1', produtoId: null }, HOJE));
check('liberacao vencida', !liberacaoVigente(
  { status: 'LIBERADO', validade: '2026-12-18', clienteId: 'c1', produtoId: null }, HOJE));
check('pendente nao vigente', !liberacaoVigente(
  { status: 'PENDENTE', validade: null, clienteId: 'c1', produtoId: null }, HOJE));

const base = { clienteId: 'c1', produtoIdsVigentes: ['plano1'], hojeISO: HOJE };
check('gratuito libera todos', alunoTemAcessoConteudo(
  { ...base, precoCentavos: 0, liberacoes: [] }));
check('pago sem liberacao bloqueia', !alunoTemAcessoConteudo(
  { ...base, precoCentavos: 1000, liberacoes: [] }));
check('pago liberado por aluno', alunoTemAcessoConteudo({
  ...base, precoCentavos: 1000,
  liberacoes: [{ status: 'LIBERADO', validade: null, clienteId: 'c1', produtoId: null }],
}));
check('pago liberado por plano vigente', alunoTemAcessoConteudo({
  ...base, precoCentavos: 1000,
  liberacoes: [{ status: 'LIBERADO', validade: null, clienteId: null, produtoId: 'plano1' }],
}));
check('plano nao vigente nao libera', !alunoTemAcessoConteudo({
  ...base, precoCentavos: 1000,
  liberacoes: [{ status: 'LIBERADO', validade: null, clienteId: null, produtoId: 'plano2' }],
}));
check('liberacao de outro aluno nao libera', !alunoTemAcessoConteudo({
  ...base, precoCentavos: 1000,
  liberacoes: [{ status: 'LIBERADO', validade: null, clienteId: 'c2', produtoId: null }],
}));
check('pedido pendente detectado', temPedidoAcessoPendente(
  [{ status: 'PENDENTE', validade: null, clienteId: 'c1', produtoId: null }], 'c1'));
check('sem pedido pendente', !temPedidoAcessoPendente(
  [{ status: 'LIBERADO', validade: null, clienteId: 'c1', produtoId: null }], 'c1'));

// White-label
check('cor valida', corValida('#0a7ea4') === '#0A7EA4' && corValida('vermelho') === null);
const padrao = resolverMarca(null, 'Academia Central');
check('marca padrao', padrao.nome === 'Academia Central'
  && padrao.corPrimaria === COR_PADRAO && padrao.logoUrl === null
  && padrao.inicial === 'A');
const marca = resolverMarca(
  { nomeExibicao: 'Studio Fit', logoUrl: 'https://exemplo.com/logo.png', corPrimaria: '#0A7EA4' },
  'Academia Central');
check('marca do tenant', marca.nome === 'Studio Fit'
  && marca.logoUrl === 'https://exemplo.com/logo.png'
  && marca.corPrimaria === '#0A7EA4' && marca.inicial === 'S');
check('hover escurece e soft clareia',
  marca.corHover !== marca.corPrimaria && marca.corSoft !== marca.corPrimaria
  && ajustarCor('#000000', 'branco', 1) === '#FFFFFF'
  && ajustarCor('#FFFFFF', 'preto', 1) === '#000000');
const invalida = resolverMarca(
  { nomeExibicao: '  ', logoUrl: 'javascript:alert(1)', corPrimaria: 'azul' }, 'Central');
check('marca invalida cai no padrao', invalida.nome === 'Central'
  && invalida.logoUrl === null && invalida.corPrimaria === COR_PADRAO);
check('estilo marca vars', estiloMarca(marca).includes('--color-brand:#0A7EA4')
  && estiloMarca(marca).includes('--color-brand-hover:'));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
