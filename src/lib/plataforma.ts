// Fase 7 plataforma e IA — regras puras (sem banco).
//
// Copiloto: análise DETERMINÍSTICA sobre os dados reais do tenant
// (regras/insights com link para a tela certa). Não há chamada a LLM
// nem chave de API inventada: quando houver credencial configurada, o
// ponto de extensão é gerarInsightsCopiloto() — trocar/complementar a
// lista de insights mantendo o mesmo formato {tipo, prioridade,
// titulo, detalhe, href}. A tela declara isso ao usuário.
//
// Segurança: chave de API só com hash SHA-256; webhook só https
// público (anti-SSRF), assinatura HMAC-SHA256 do corpo; segredo
// exibido uma vez e mascarado depois.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// ------------------------------------------------------------------
// Permissões granulares
// ------------------------------------------------------------------
export const PERMISSOES = [
  'financeiro', 'biblioteca', 'comunicacao',
  'relatorios', 'configuracoes', 'integracoes',
] as const;
export type Permissao = (typeof PERMISSOES)[number];

export const PERMISSAO_LABEL: Record<Permissao, string> = {
  financeiro: 'Financeiro',
  biblioteca: 'Biblioteca',
  comunicacao: 'Comunicação',
  relatorios: 'Relatórios e Copiloto',
  configuracoes: 'Configurações',
  integracoes: 'Integrações (chaves e webhooks)',
};

export function isPermissao(v: unknown): v is Permissao {
  return typeof v === 'string' && (PERMISSOES as readonly string[]).includes(v);
}

/**
 * Padrão compatível com o que já existia: admin tem tudo (e não é
 * revogável); personal mantém financeiro/biblioteca/comunicação e
 * ganha relatórios, mas configurações/integrações são novas e nascem
 * só do admin até ele conceder; aluno não tem permissão de gestão.
 * Linha em usuario_permissoes sobrescreve o padrão (conceder/revogar).
 */
export function permissaoPadrao(role: string, permissao: Permissao): boolean {
  if (role === 'admin') return true;
  if (role === 'personal') {
    return permissao === 'financeiro' || permissao === 'biblioteca'
      || permissao === 'comunicacao' || permissao === 'relatorios';
  }
  return false;
}

export function resolverPermissoes(
  role: string,
  linhas: { permissao: string; concedido: boolean }[],
): Record<Permissao, boolean> {
  const mapa = {} as Record<Permissao, boolean>;
  for (const p of PERMISSOES) mapa[p] = permissaoPadrao(role, p);
  if (role !== 'admin') {
    for (const l of linhas) {
      if (isPermissao(l.permissao)) mapa[l.permissao] = l.concedido;
    }
  }
  return mapa;
}

// ------------------------------------------------------------------
// Configurações do tenant
// ------------------------------------------------------------------
export const MODULOS = [
  'financeiro', 'biblioteca', 'comunicacao', 'prescricao', 'loja', 'nps',
] as const;

export interface ConfigTenant {
  nomeExibicao: string | null;
  logoUrl: string | null;
  corPrimaria: string | null;
  fusoHorario: string;
  moeda: string;
  diasAlertaVencimento: number;
  diasAlertaAniversario: number;
  modulos: Record<string, boolean>;
}

export const CONFIG_PADRAO: ConfigTenant = {
  nomeExibicao: null,
  logoUrl: null,
  corPrimaria: null,
  fusoHorario: 'America/Sao_Paulo',
  moeda: 'BRL',
  diasAlertaVencimento: 7,
  diasAlertaAniversario: 7,
  modulos: Object.fromEntries(MODULOS.map((m) => [m, true])),
};

const texto = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

function inteiroNaFaixa(v: unknown, min: number, max: number, padrao: number) {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : padrao;
}

export function validarConfig(
  d: Record<string, any>,
): { ok: true; dados: ConfigTenant } | { ok: false; erro: string } {
  const cor = texto(d.corPrimaria, 7);
  if (cor && !/^#[0-9a-fA-F]{6}$/.test(cor)) {
    return { ok: false, erro: 'Cor primária precisa ser hex #RRGGBB' };
  }
  const logo = texto(d.logoUrl, 2000);
  if (logo) {
    let u: URL;
    try { u = new URL(logo); } catch { return { ok: false, erro: 'URL do logo inválida' }; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') {
      return { ok: false, erro: 'URL do logo precisa ser http(s)' };
    }
  }
  const fuso = texto(d.fusoHorario, 64) ?? CONFIG_PADRAO.fusoHorario;
  try {
    Intl.DateTimeFormat('pt-BR', { timeZone: fuso });
  } catch {
    return { ok: false, erro: `Fuso horário inválido: ${fuso}` };
  }
  const moeda = (typeof d.moeda === 'string' && d.moeda.trim()
    ? d.moeda.trim() : 'BRL').toUpperCase();
  if (!/^[A-Z]{3}$/.test(moeda)) return { ok: false, erro: 'Moeda precisa ter 3 letras (ex.: BRL)' };
  const modulosBrutos = (d.modulos && typeof d.modulos === 'object') ? d.modulos : {};
  const modulos: Record<string, boolean> = {};
  for (const m of MODULOS) modulos[m] = modulosBrutos[m] !== false && modulosBrutos[m] !== 'false';
  return {
    ok: true,
    dados: {
      nomeExibicao: texto(d.nomeExibicao, 255),
      logoUrl: logo,
      corPrimaria: cor ? cor.toUpperCase() : null,
      fusoHorario: fuso,
      moeda,
      diasAlertaVencimento: inteiroNaFaixa(d.diasAlertaVencimento, 0, 90, 7),
      diasAlertaAniversario: inteiroNaFaixa(d.diasAlertaAniversario, 0, 90, 7),
      modulos,
    },
  };
}

// ------------------------------------------------------------------
// Chaves de API e segredos
// ------------------------------------------------------------------
export function gerarChaveApi(): { chave: string; prefixo: string; hash: string } {
  const segredo = randomBytes(24).toString('base64url');
  const chave = `wb_live_${segredo}`;
  return { chave, prefixo: chave.slice(0, 16), hash: hashChaveApi(chave) };
}

export function hashChaveApi(chave: string): string {
  return createHash('sha256').update(chave).digest('hex');
}

export function gerarSegredoWebhook(): string {
  return `whsec_${randomBytes(24).toString('base64url')}`;
}

/** Máscara para exibição depois da criação: nunca o segredo inteiro. */
export function mascararSegredo(segredo: string): string {
  if (!segredo) return '••••';
  return `${segredo.slice(0, 6)}••••${segredo.slice(-4)}`;
}

export function assinarPayload(segredo: string, corpo: string): string {
  return `sha256=${createHmac('sha256', segredo).update(corpo).digest('hex')}`;
}

export function assinaturaValida(segredo: string, corpo: string, assinatura: string): boolean {
  const esperado = Buffer.from(assinarPayload(segredo, corpo));
  const recebido = Buffer.from(assinatura ?? '');
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

// ------------------------------------------------------------------
// Webhooks: anti-SSRF
// ------------------------------------------------------------------
export const EVENTOS_WEBHOOK = [
  'teste', 'nps.resposta', 'cliente.criado', 'pagamento.registrado',
] as const;
export type EventoWebhook = (typeof EVENTOS_WEBHOOK)[number];

export function isEventoWebhook(v: unknown): v is EventoWebhook {
  return typeof v === 'string' && (EVENTOS_WEBHOOK as readonly string[]).includes(v);
}

/** IPv4 privado/reservado/loopback/link-local/CGNAT/multicast. */
export function ipv4Privado(ip: string): boolean {
  const partes = ip.split('.').map(Number);
  if (partes.length !== 4 || partes.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // malformado = recusar
  }
  const [a, b] = partes;
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0)
    || (a === 192 && b === 88)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19 || b === 51))
    || (a === 203 && b === 0)
    || a >= 224;
}

/** IPv6 loopback/ULA/link-local/multicast/mapeado privado. */
export function ipv6Privado(ipBruto: string): boolean {
  const ip = ipBruto.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::1' || ip === '::') return true;
  if (ip.startsWith('fe8') || ip.startsWith('fe9')
    || ip.startsWith('fea') || ip.startsWith('feb')) return true; // fe80::/10
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7
  if (ip.startsWith('ff')) return true; // multicast
  const mapeado = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapeado) return ipv4Privado(mapeado[1]);
  return false;
}

export function ipPrivado(ip: string): boolean {
  return ip.includes(':') ? ipv6Privado(ip) : ipv4Privado(ip);
}

/**
 * Valida a URL de destino do webhook sem resolver DNS (a resolução é
 * conferida de novo no envio, contra DNS rebinding): só https
 * público, sem credencial embutida, porta padrão 443, host que não
 * seja localhost/.local/IP privado.
 */
export function validarWebhookUrl(
  bruto: unknown,
): { ok: true; url: string } | { ok: false; erro: string } {
  if (typeof bruto !== 'string' || !bruto.trim()) {
    return { ok: false, erro: 'URL do webhook é obrigatória' };
  }
  let u: URL;
  try { u = new URL(bruto.trim()); } catch { return { ok: false, erro: 'URL do webhook inválida' }; }
  if (u.protocol !== 'https:') return { ok: false, erro: 'Webhook só aceita https' };
  if (u.username || u.password) return { ok: false, erro: 'URL do webhook não pode ter credencial embutida' };
  if (u.port && u.port !== '443') return { ok: false, erro: 'Webhook só aceita a porta 443' };
  const host = u.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, erro: 'Webhook não pode apontar para rede interna' };
  }
  const ehIpv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const ehIpv6 = host.includes(':');
  if ((ehIpv4 || ehIpv6) && ipPrivado(host)) {
    return { ok: false, erro: 'Webhook não pode apontar para IP privado/reservado' };
  }
  if (!ehIpv4 && !ehIpv6 && !host.includes('.')) {
    return { ok: false, erro: 'Webhook precisa de um domínio público' };
  }
  return { ok: true, url: u.toString() };
}

export function validarWebhook(d: Record<string, any>) {
  const nome = texto(d.nome, 120);
  if (!nome) return { ok: false as const, erro: 'Nome do webhook é obrigatório' };
  const url = validarWebhookUrl(d.url);
  if (!url.ok) return url;
  const eventosBrutos = Array.isArray(d.eventos)
    ? d.eventos
    : String(d.eventos ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const eventos = [...new Set(eventosBrutos.filter(isEventoWebhook))];
  if (eventos.length === 0) {
    return { ok: false as const, erro: `Escolha ao menos um evento (${EVENTOS_WEBHOOK.join(', ')})` };
  }
  return { ok: true as const, dados: { nome, url: url.url, eventos } };
}

// ------------------------------------------------------------------
// NPS
// ------------------------------------------------------------------
export function validarNotaNps(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 10 ? n : null;
}

export interface ResumoNps {
  respostas: number;
  media: number | null;
  promotores: number;
  neutros: number;
  detratores: number;
  /** % promotores − % detratores, arredondado (−100..100). */
  nps: number | null;
}

export function calcularNps(notas: number[]): ResumoNps {
  const validas = notas.filter((n) => validarNotaNps(n) !== null);
  const promotores = validas.filter((n) => n >= 9).length;
  const detratores = validas.filter((n) => n <= 6).length;
  const neutros = validas.length - promotores - detratores;
  if (validas.length === 0) {
    return { respostas: 0, media: null, promotores: 0, neutros: 0, detratores: 0, nps: null };
  }
  const media = Math.round((validas.reduce((s, n) => s + n, 0) / validas.length) * 10) / 10;
  const nps = Math.round(((promotores - detratores) / validas.length) * 100);
  return { respostas: validas.length, media, promotores, neutros, detratores, nps };
}

// ------------------------------------------------------------------
// Engajamento / churn / renovação
// ------------------------------------------------------------------
export interface EngajamentoCliente {
  clienteId: string;
  nome: string;
  execucoes30d: number;
  diario30d: number;
  feedbacks30d: number;
  presencas30d: number;
  /** Dias desde a última atividade conhecida; null = nunca. */
  diasSemAtividade: number | null;
  inadimplente: boolean;
  valorInadimplenteCentavos: number;
}

export function totalEngajamento(e: EngajamentoCliente): number {
  return e.execucoes30d + e.diario30d + e.feedbacks30d + e.presencas30d;
}

/**
 * Score de risco de churn 0–100, simples e explicado (não é modelo
 * estatístico): inatividade pesa mais, inadimplência soma, e zero
 * engajamento em 30 dias soma. Faixas: <30 baixo, 30–59 médio, ≥60 alto.
 */
export function scoreChurn(e: EngajamentoCliente): {
  score: number; faixa: 'baixo' | 'medio' | 'alto'; motivos: string[];
} {
  let score = 0;
  const motivos: string[] = [];
  const dias = e.diasSemAtividade;
  if (dias === null) { score += 40; motivos.push('sem atividade registrada'); }
  else if (dias >= 30) { score += 40; motivos.push(`${dias} dias sem atividade`); }
  else if (dias >= 14) { score += 25; motivos.push(`${dias} dias sem atividade`); }
  else if (dias >= 7) { score += 10; motivos.push(`${dias} dias sem atividade`); }
  if (e.inadimplente) { score += 35; motivos.push('mensalidade vencida em aberto'); }
  if (totalEngajamento(e) === 0) { score += 25; motivos.push('zero engajamento nos últimos 30 dias'); }
  score = Math.min(100, score);
  return {
    score,
    faixa: score >= 60 ? 'alto' : score >= 30 ? 'medio' : 'baixo',
    motivos,
  };
}

export function diasEntre(deISO: string, ateISO: string): number {
  const ms = Date.parse(`${ateISO}T00:00:00Z`) - Date.parse(`${deISO}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

/** Próximo aniversário (mês/dia) a partir de hoje; devolve dias até lá. */
export function diasAteAniversario(nascimentoISO: string | null, hojeISO: string): number | null {
  if (!nascimentoISO) return null;
  const [, mes, dia] = nascimentoISO.split('-').map(Number);
  if (!mes || !dia) return null;
  const ano = Number(hojeISO.slice(0, 4));
  const monta = (a: number) =>
    `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  let alvo = monta(ano);
  if (alvo < hojeISO) alvo = monta(ano + 1);
  return diasEntre(hojeISO, alvo);
}

// ------------------------------------------------------------------
// Copiloto determinístico
// ------------------------------------------------------------------
export interface InsightCopiloto {
  tipo: string;
  prioridade: 'alta' | 'media' | 'baixa';
  titulo: string;
  detalhe: string;
  href: string;
}

export interface DadosCopiloto {
  inadimplentes: { quantidade: number; valorCentavos: number };
  vencendoEmBreve: { quantidade: number; dias: number };
  aniversariantes: { nome: string; emDias: number }[];
  semTreinoRecente: { nome: string; dias: number | null }[];
  semFeedbackRecente: { nome: string }[];
  churnAlto: { nome: string; score: number; motivos: string[] }[];
  preCadastrosParados: number;
  nps: ResumoNps;
  formatarValor: (centavos: number) => string;
}

/**
 * Gera os insights do Copiloto a partir de agregados reais do tenant.
 * Ponto de extensão para LLM: quando houver chave configurada, esta
 * função pode ser complementada/substituída mantendo o formato.
 */
export function gerarInsightsCopiloto(d: DadosCopiloto): InsightCopiloto[] {
  const insights: InsightCopiloto[] = [];
  if (d.inadimplentes.quantidade > 0) {
    insights.push({
      tipo: 'inadimplencia', prioridade: 'alta',
      titulo: `${d.inadimplentes.quantidade} cobrança(s) vencida(s) em aberto`,
      detalhe: `Total de ${d.formatarValor(d.inadimplentes.valorCentavos)}. `
        + 'Cobre pelo template de mensagem (WhatsApp manual) ou renegocie o vencimento.',
      href: '/app/personal/financeiro',
    });
  }
  for (const c of d.churnAlto.slice(0, 5)) {
    insights.push({
      tipo: 'churn', prioridade: 'alta',
      titulo: `Risco alto de churn: ${c.nome} (score ${c.score})`,
      detalhe: `Motivos: ${c.motivos.join('; ')}. Chame no chat e proponha um retorno simples.`,
      href: '/app/personal/comunicacao',
    });
  }
  if (d.vencendoEmBreve.quantidade > 0) {
    insights.push({
      tipo: 'renovacao', prioridade: 'media',
      titulo: `${d.vencendoEmBreve.quantidade} cobrança(s) vencem em até ${d.vencendoEmBreve.dias} dias`,
      detalhe: 'Avise antes do vencimento para reduzir inadimplência.',
      href: '/app/personal/financeiro',
    });
  }
  if (d.semTreinoRecente.length > 0) {
    const nomes = d.semTreinoRecente.slice(0, 5).map((c) => c.nome).join(', ');
    insights.push({
      tipo: 'sem_treino', prioridade: 'media',
      titulo: `${d.semTreinoRecente.length} cliente(s) sem execução de treino há 14+ dias`,
      detalhe: `${nomes}${d.semTreinoRecente.length > 5 ? ' e outros' : ''}. `
        + 'Confira se o treino está prescrito e mande um incentivo.',
      href: '/app/personal/clientes',
    });
  }
  if (d.semFeedbackRecente.length > 0) {
    insights.push({
      tipo: 'sem_feedback', prioridade: 'baixa',
      titulo: `${d.semFeedbackRecente.length} cliente(s) sem feedback há 30+ dias`,
      detalhe: 'Feedback curto mantém o aluno engajado: registre um check-in na prescrição.',
      href: '/app/personal/clientes',
    });
  }
  for (const a of d.aniversariantes.slice(0, 5)) {
    insights.push({
      tipo: 'aniversario', prioridade: 'baixa',
      titulo: a.emDias === 0
        ? `Aniversário hoje: ${a.nome}`
        : `Aniversário em ${a.emDias} dia(s): ${a.nome}`,
      detalhe: 'Mande uma mensagem de parabéns pelo chat ou template manual.',
      href: '/app/personal/comunicacao',
    });
  }
  if (d.preCadastrosParados > 0) {
    insights.push({
      tipo: 'pre_cadastro', prioridade: 'media',
      titulo: `${d.preCadastrosParados} pré-cadastro(s) aguardando avanço`,
      detalhe: 'Mova a etapa no CRM ou faça o primeiro contato para não esfriar o lead.',
      href: '/app/personal/clientes',
    });
  }
  if (d.nps.respostas >= 3 && d.nps.nps !== null && d.nps.nps < 30) {
    insights.push({
      tipo: 'nps', prioridade: 'media',
      titulo: `NPS em ${d.nps.nps} (${d.nps.respostas} respostas)`,
      detalhe: 'Leia os comentários dos detratores e trate a causa mais citada.',
      href: '/app/personal/plataforma',
    });
  }
  const peso = { alta: 0, media: 1, baixa: 2 } as const;
  return insights.sort((a, b) => peso[a.prioridade] - peso[b.prioridade]);
}

export const PLATAFORMA_TIPOS = [
  'definir_permissao', 'salvar_config', 'salvar_modelo_config',
  'aplicar_modelo_config', 'criar_chave_api', 'revogar_chave_api',
  'criar_webhook', 'testar_webhook', 'criar_pesquisa_nps',
  'encerrar_pesquisa_nps',
] as const;
export type PlataformaTipo = (typeof PLATAFORMA_TIPOS)[number];

export function isPlataformaTipo(v: unknown): v is PlataformaTipo {
  return typeof v === 'string' && (PLATAFORMA_TIPOS as readonly string[]).includes(v);
}
