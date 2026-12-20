// Fase F (WebDiet — monetização extra) — núcleo puro, sem I/O.
// Loja da academia (pedido interno, SEM cobrança real), biblioteca de
// conteúdos/cursos liberados por aluno/plano e white-label (marca do
// tenant). Queries em monetizacao-queries.ts.

export const PRODUTO_TIPOS = ['PLANO', 'EVENTO', 'AVULSO', 'SUPLEMENTO'] as const;
export type ProdutoTipo = (typeof PRODUTO_TIPOS)[number];
export const PRODUTO_TIPO_LABEL: Record<ProdutoTipo, string> = {
  PLANO: 'Plano',
  EVENTO: 'Evento',
  AVULSO: 'Produto avulso',
  SUPLEMENTO: 'Suplemento',
};
export const isProdutoTipo = (v: unknown): v is ProdutoTipo =>
  typeof v === 'string' && (PRODUTO_TIPOS as readonly string[]).includes(v);

/** Produto de vitrine (loja do aluno/página pública): não é plano. */
export function ehVitrine(tipo: string, vitrine: boolean): boolean {
  return vitrine && (tipo === 'SUPLEMENTO' || tipo === 'AVULSO');
}

// ------------------------------------------------------------------ loja
export const PEDIDO_INTERNO_STATUS = [
  'PENDENTE', 'CONFIRMADO', 'ENTREGUE', 'CANCELADO',
] as const;
export type PedidoInternoStatus = (typeof PEDIDO_INTERNO_STATUS)[number];
export const PEDIDO_STATUS_LABEL: Record<string, string> = {
  PENDENTE: 'Pendente',
  CONFIRMADO: 'Confirmado',
  ENTREGUE: 'Entregue',
  CANCELADO: 'Cancelado',
  PAGO: 'Pago',
  RECUSADO: 'Recusado',
  EXPIRADO: 'Expirado',
};
export const isPedidoInternoStatus = (v: unknown): v is PedidoInternoStatus =>
  typeof v === 'string' && (PEDIDO_INTERNO_STATUS as readonly string[]).includes(v);

/**
 * Transições do pedido interno da loja. PAGO/RECUSADO/EXPIRADO são do
 * checkout Mercado Pago e não mudam por aqui; ENTREGUE/CANCELADO são
 * finais. Cancelar CONFIRMADO devolve estoque/cupom (queries).
 */
export function transicaoPedidoValida(de: string, para: string): boolean {
  if (de === para) return false;
  if (de === 'PENDENTE') return para === 'CONFIRMADO' || para === 'CANCELADO';
  if (de === 'CONFIRMADO') return para === 'ENTREGUE' || para === 'CANCELADO';
  return false;
}

export function validarQuantidade(v: unknown): number {
  const n = Number(v ?? 1);
  if (!Number.isInteger(n) || n < 1 || n > 99) {
    throw new Error('Quantidade precisa ser um inteiro entre 1 e 99');
  }
  return n;
}

/** Estoque null = sem controle; senão precisa cobrir a quantidade. */
export function estoqueSuficiente(estoque: number | null, quantidade: number): boolean {
  return estoque === null || estoque >= quantidade;
}

export function validarEstoque(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) {
    throw new Error('Estoque precisa ser um inteiro maior ou igual a zero');
  }
  return n;
}

export function urlHttpValida(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  let u: URL;
  try { u = new URL(v.trim()); } catch { throw new Error('URL inválida'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new Error('URL precisa ser http(s)');
  }
  return u.toString().slice(0, 2000);
}

// -------------------------------------------------------------- conteúdos
export const CONTEUDO_TIPOS = ['TEXTO', 'LINK', 'VIDEO', 'CURSO'] as const;
export type ConteudoTipo = (typeof CONTEUDO_TIPOS)[number];
export const CONTEUDO_TIPO_LABEL: Record<ConteudoTipo, string> = {
  TEXTO: 'Texto',
  LINK: 'Link',
  VIDEO: 'Vídeo',
  CURSO: 'Curso',
};
export const isConteudoTipo = (v: unknown): v is ConteudoTipo =>
  typeof v === 'string' && (CONTEUDO_TIPOS as readonly string[]).includes(v);

export const LIBERACAO_STATUS = ['PENDENTE', 'LIBERADO', 'CANCELADO'] as const;
export type LiberacaoStatus = (typeof LIBERACAO_STATUS)[number];
export const isLiberacaoStatus = (v: unknown): v is LiberacaoStatus =>
  typeof v === 'string' && (LIBERACAO_STATUS as readonly string[]).includes(v);

export interface ConteudoValidado {
  titulo: string;
  descricao: string | null;
  tipo: ConteudoTipo;
  corpo: string | null;
  url: string | null;
  capaUrl: string | null;
  precoCentavos: number;
  publicado: boolean;
  ordem: number;
}

const textoLimpo = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

export function validarConteudo(d: Record<string, unknown>): ConteudoValidado {
  const titulo = textoLimpo(d.titulo, 200);
  if (!titulo || titulo.length < 2) throw new Error('Título do conteúdo é obrigatório');
  const tipo = isConteudoTipo(d.tipo) ? d.tipo : 'TEXTO';
  const corpo = textoLimpo(d.corpo, 20000);
  const url = d.url ? urlHttpValida(d.url) : null;
  if (tipo === 'TEXTO' && !corpo) {
    throw new Error('Conteúdo em texto precisa do corpo do texto');
  }
  if (tipo !== 'TEXTO' && !url) {
    throw new Error('Conteúdo de link/vídeo/curso precisa da URL');
  }
  const preco = Number(d.precoCentavos ?? 0);
  if (!Number.isInteger(preco) || preco < 0 || preco > 10000000) {
    throw new Error('Preço precisa ser zero (gratuito) ou um valor em centavos');
  }
  const ordem = Number(d.ordem ?? 0);
  if (!Number.isInteger(ordem) || ordem < -999 || ordem > 999) {
    throw new Error('Ordem inválida');
  }
  return {
    titulo,
    descricao: textoLimpo(d.descricao, 2000),
    tipo,
    corpo,
    url,
    capaUrl: d.capaUrl ? urlHttpValida(d.capaUrl) : null,
    precoCentavos: preco,
    publicado: d.publicado === true || d.publicado === 'true' || d.publicado === 'on',
    ordem,
  };
}

export interface LiberacaoAcesso {
  status: string;
  validade: string | null;
  clienteId: string | null;
  produtoId: string | null;
}

/** Liberação vigente hoje (LIBERADO e dentro da validade). */
export function liberacaoVigente(l: LiberacaoAcesso, hojeISO: string): boolean {
  return l.status === 'LIBERADO' && (!l.validade || l.validade >= hojeISO);
}

/**
 * Acesso do aluno a um conteúdo publicado: gratuito libera todo aluno
 * do tenant; pago libera por liberação direta ao cliente ou por plano
 * (produto) que o aluno tem vigente. Sem isso, corpo/URL não saem.
 */
export function alunoTemAcessoConteudo(input: {
  precoCentavos: number;
  clienteId: string;
  liberacoes: LiberacaoAcesso[];
  produtoIdsVigentes: string[];
  hojeISO: string;
}): boolean {
  if (input.precoCentavos <= 0) return true;
  return input.liberacoes.some((l) => liberacaoVigente(l, input.hojeISO) && (
    l.clienteId === input.clienteId
    || (l.produtoId !== null && input.produtoIdsVigentes.includes(l.produtoId))
  ));
}

/** Pedido de acesso pendente do aluno (aguardando o treinador). */
export function temPedidoAcessoPendente(
  liberacoes: LiberacaoAcesso[], clienteId: string,
): boolean {
  return liberacoes.some(
    (l) => l.status === 'PENDENTE' && l.clienteId === clienteId,
  );
}

// ------------------------------------------------------------ white-label
export const COR_PADRAO = '#DC2626';

export interface Marca {
  nome: string;
  logoUrl: string | null;
  corPrimaria: string;
  corHover: string;
  corSoft: string;
  inicial: string;
}

function hexParaRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbParaHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
    .toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** Mistura a cor com preto (fator<1 escurece) ou branco (clareia). */
export function ajustarCor(hex: string, alvo: 'preto' | 'branco', peso: number): string {
  const rgb = hexParaRgb(hex);
  if (!rgb) return COR_PADRAO;
  const destino = alvo === 'preto' ? 0 : 255;
  const [r, g, b] = rgb.map((v) => v + (destino - v) * Math.max(0, Math.min(1, peso)));
  return rgbParaHex(r, g, b);
}

export function corValida(v: unknown): string | null {
  return typeof v === 'string' && hexParaRgb(v) ? v.trim().toUpperCase() : null;
}

/**
 * Marca efetiva do tenant: nome de exibição/logo/cor das configurações,
 * com padrão WBMonster quando não configurado ou inválido. Logo só
 * http(s) (upload real fora de escopo; logo por URL).
 */
export function resolverMarca(
  config: { nomeExibicao?: string | null; logoUrl?: string | null; corPrimaria?: string | null } | null,
  nomeAcademia: string,
): Marca {
  const nome = config?.nomeExibicao?.trim() || nomeAcademia?.trim() || 'Academia';
  let logoUrl: string | null = null;
  try { logoUrl = config?.logoUrl ? urlHttpValida(config.logoUrl) : null; } catch { logoUrl = null; }
  const corPrimaria = corValida(config?.corPrimaria) ?? COR_PADRAO;
  return {
    nome,
    logoUrl,
    corPrimaria,
    corHover: ajustarCor(corPrimaria, 'preto', 0.18),
    corSoft: ajustarCor(corPrimaria, 'branco', 0.92),
    inicial: nome.charAt(0).toUpperCase() || 'A',
  };
}

/** Variáveis CSS da marca (sobrescrevem o @theme do Tailwind). */
export function estiloMarca(marca: Marca): string {
  return `--color-brand:${marca.corPrimaria};--color-brand-hover:${marca.corHover};`
    + `--color-brand-soft:${marca.corSoft};`;
}
