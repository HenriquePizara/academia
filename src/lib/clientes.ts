// Fase 2 clientes CRM — regras puras (sem banco), testáveis isoladas:
// etapas/entregas, aniversariante, filtros e CSV importar/exportar.
import { normalizarTelefone } from './telefone';

export const ETAPAS = [
  'PRE_CADASTRO',
  'AGUARDANDO',
  'EM_ATENDIMENTO',
  'EM_ACOMPANHAMENTO',
  'INATIVO',
] as const;
export type Etapa = (typeof ETAPAS)[number];

export const ETAPA_LABEL: Record<Etapa, string> = {
  PRE_CADASTRO: 'Pré-cadastro',
  AGUARDANDO: 'Aguardando',
  EM_ATENDIMENTO: 'Em atendimento',
  EM_ACOMPANHAMENTO: 'Em acompanhamento',
  INATIVO: 'Inativo',
};

export const SEXOS = ['MASCULINO', 'FEMININO', 'OUTRO', 'NAO_INFORMADO'] as const;
export type Sexo = (typeof SEXOS)[number];

export const SEXO_LABEL: Record<Sexo, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  OUTRO: 'Outro',
  NAO_INFORMADO: 'Não informado',
};

export const ENTREGAS = ['ANAMNESE', 'TREINO', 'DIETA', 'AVALIACAO', 'FEEDBACK'] as const;
export type EntregaTipo = (typeof ENTREGAS)[number];

export const ENTREGA_LABEL: Record<EntregaTipo, string> = {
  ANAMNESE: 'Anamnese',
  TREINO: 'Treino',
  DIETA: 'Dieta',
  AVALIACAO: 'Avaliação',
  FEEDBACK: 'Feedback',
};

export function isEtapa(v: unknown): v is Etapa {
  return typeof v === 'string' && (ETAPAS as readonly string[]).includes(v);
}
export function isSexo(v: unknown): v is Sexo {
  return typeof v === 'string' && (SEXOS as readonly string[]).includes(v);
}
export function isEntregaTipo(v: unknown): v is EntregaTipo {
  return typeof v === 'string' && (ENTREGAS as readonly string[]).includes(v);
}

/** Pré-cadastro = lead aguardando ativação (ainda não entrou em atendimento). */
export function isPreCadastro(etapa: Etapa): boolean {
  return etapa === 'PRE_CADASTRO';
}

function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function chave(s: string): string {
  return semAcento(s.trim().toLowerCase()).replace(/[\s-]+/g, '_');
}

/** Aceita código (EM_ATENDIMENTO) ou rótulo ("Em atendimento"). */
export function parseEtapa(v: string | null | undefined): Etapa | null {
  if (!v || !v.trim()) return null;
  const k = chave(v).toUpperCase();
  if (isEtapa(k)) return k;
  for (const e of ETAPAS) if (chave(ETAPA_LABEL[e]).toUpperCase() === k) return e;
  return null;
}

/** Aceita M/F, masculino/feminino, outro, vazio = não informado. */
export function parseSexo(v: string | null | undefined): Sexo | null {
  if (!v || !v.trim()) return 'NAO_INFORMADO';
  const k = chave(v);
  if (k === 'm' || k === 'masculino' || k === 'homem') return 'MASCULINO';
  if (k === 'f' || k === 'feminino' || k === 'mulher') return 'FEMININO';
  if (k === 'outro') return 'OUTRO';
  if (k === 'nao_informado' || k === 'nao informado') return 'NAO_INFORMADO';
  if (isSexo(v.trim().toUpperCase())) return v.trim().toUpperCase() as Sexo;
  return null;
}

export function normalizarEmail(email: string | null | undefined): string | null {
  const e = email?.trim().toLowerCase();
  return e ? e : null;
}

export function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Altura em cm: aceita 175, "1,75" e "1.75" (metros). Faixa sã 50–260cm. */
export function parseAlturaCm(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  const cm = n < 3 ? Math.round(n * 100) : Math.round(n);
  return cm >= 50 && cm <= 260 ? cm : null;
}

function dataReal(ano: number, mes: number, dia: number): boolean {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Data de nascimento: aceita YYYY-MM-DD e DD/MM/YYYY. Devolve ISO ou null. */
export function parseDataNascimento(v: string | null | undefined): string | null {
  if (!v || !v.trim()) return null;
  const s = v.trim();
  let ano = 0, mes = 0, dia = 0;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (iso) { ano = +iso[1]; mes = +iso[2]; dia = +iso[3]; }
  else if (br) { dia = +br[1]; mes = +br[2]; ano = +br[3]; }
  else return null;
  if (ano < 1900 || ano > new Date().getUTCFullYear() || !dataReal(ano, mes, dia)) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${ano}-${pad(mes)}-${pad(dia)}`;
}

export interface ClienteInput {
  nome: string;
  email: string | null;
  telefone: string | null;
  dataNascimento: string | null;
  sexo: Sexo;
  alturaCm: number | null;
  fotoUrl: string | null;
  observacoes: string | null;
  etapa: Etapa;
  etiquetas: string[];
}

/**
 * Valida/normaliza um cliente vindo de formulário, API ou linha de CSV.
 * Devolve os dados prontos ou a lista de motivos de rejeição (pt-BR).
 */
export function validarCliente(
  bruto: Record<string, string | number | null | undefined>,
): { ok: true; dados: ClienteInput } | { ok: false; motivos: string[] } {
  const motivos: string[] = [];
  const texto = (k: string) => {
    const v = bruto[k];
    return v === null || v === undefined ? '' : String(v).trim();
  };

  const nome = texto('nome');
  if (nome.length < 2) motivos.push('nome obrigatório (mínimo 2 caracteres)');
  if (nome.length > 255) motivos.push('nome acima de 255 caracteres');

  const email = normalizarEmail(texto('email'));
  if (email && !emailValido(email)) motivos.push(`e-mail inválido: ${texto('email')}`);

  const telefoneBruto = texto('telefone') || texto('whatsapp');
  const telefone = telefoneBruto ? normalizarTelefone(telefoneBruto) : null;
  if (telefoneBruto && !telefone) motivos.push(`telefone/WhatsApp inválido: ${telefoneBruto}`);

  const nascBruto = texto('data_nascimento') || texto('dataNascimento') || texto('nascimento');
  const dataNascimento = nascBruto ? parseDataNascimento(nascBruto) : null;
  if (nascBruto && !dataNascimento) motivos.push(`data de nascimento inválida: ${nascBruto}`);

  const sexo = parseSexo(texto('sexo'));
  if (!sexo) motivos.push(`sexo inválido: ${texto('sexo')}`);

  const alturaBruto = texto('altura_cm') || texto('alturaCm') || texto('altura');
  const alturaCm = alturaBruto ? parseAlturaCm(alturaBruto) : null;
  if (alturaBruto && alturaCm === null) motivos.push(`altura inválida: ${alturaBruto}`);

  const etapaBruto = texto('etapa');
  const etapa = etapaBruto ? parseEtapa(etapaBruto) : 'PRE_CADASTRO';
  if (!etapa) motivos.push(`etapa inválida: ${etapaBruto}`);

  const fotoUrl = texto('foto_url') || texto('fotoUrl') || null;
  if (fotoUrl && !/^https?:\/\//i.test(fotoUrl)) motivos.push('foto deve ser uma URL http(s)');

  const etiquetas = (texto('etiquetas') || '')
    .split(/[|;]/)
    .map((e) => e.trim())
    .filter(Boolean)
    .map((e) => e.slice(0, 80));

  if (motivos.length > 0) return { ok: false, motivos };
  return {
    ok: true,
    dados: {
      nome,
      email,
      telefone,
      dataNascimento,
      sexo: sexo as Sexo,
      alturaCm,
      fotoUrl,
      observacoes: texto('observacoes') || null,
      etapa: etapa as Etapa,
      etiquetas: [...new Set(etiquetas)],
    },
  };
}

// ---------------------------------------------------------------- aniversário

/** Aniversariante no mês (1-12) e, se informado, no dia exato. */
export function ehAniversariante(
  dataNascimento: string | null | undefined,
  mes: number,
  dia?: number | null,
): boolean {
  if (!dataNascimento) return false;
  const m = dataNascimento.match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (!m) return false;
  if (Number(m[1]) !== mes) return false;
  return dia === null || dia === undefined ? true : Number(m[2]) === dia;
}

export function idadeEm(dataNascimento: string | null | undefined, hojeISO: string): number | null {
  if (!dataNascimento) return null;
  const [ano, mes, dia] = dataNascimento.split('-').map(Number);
  const [hAno, hMes, hDia] = hojeISO.split('-').map(Number);
  if (!ano || !hAno) return null;
  let idade = hAno - ano;
  if (hMes < mes || (hMes === mes && hDia < dia)) idade -= 1;
  return idade >= 0 ? idade : null;
}

// -------------------------------------------------------------------- filtros

export interface ClienteFiltros {
  busca?: string;
  etapa?: Etapa | null;
  etiquetaId?: string | null;
  responsavelId?: string | null; // personal responsável ou da etapa
  aniversarianteMes?: number | null;
  aniversarianteDia?: number | null;
  somentePreCadastros?: boolean;
}

export interface ClienteFiltravel {
  nome: string;
  email: string | null;
  telefone: string | null;
  dataNascimento: string | null;
  etapa: Etapa;
  personalId: string | null;
  etapaResponsavelId: string | null;
  etiquetaIds: string[];
}

export function clientePassaNosFiltros(c: ClienteFiltravel, f: ClienteFiltros): boolean {
  if (f.somentePreCadastros && !isPreCadastro(c.etapa)) return false;
  if (f.etapa && c.etapa !== f.etapa) return false;
  if (f.etiquetaId && !c.etiquetaIds.includes(f.etiquetaId)) return false;
  if (f.responsavelId && c.personalId !== f.responsavelId && c.etapaResponsavelId !== f.responsavelId) {
    return false;
  }
  if (f.aniversarianteMes && !ehAniversariante(c.dataNascimento, f.aniversarianteMes, f.aniversarianteDia)) {
    return false;
  }
  const busca = f.busca?.trim().toLowerCase();
  if (busca) {
    const digitos = busca.replace(/\D/g, '');
    const alvo = [c.nome, c.email ?? ''].join(' ').toLowerCase();
    const telOk = digitos.length >= 4 && (c.telefone ?? '').includes(digitos);
    if (!semAcento(alvo).includes(semAcento(busca)) && !telOk) return false;
  }
  return true;
}

export function filtrarClientes<T extends ClienteFiltravel>(lista: T[], f: ClienteFiltros): T[] {
  return lista.filter((c) => clientePassaNosFiltros(c, f));
}

// ------------------------------------------------------------------------ CSV

export const CSV_COLUNAS = [
  'nome', 'email', 'telefone', 'data_nascimento', 'sexo',
  'altura_cm', 'etapa', 'etiquetas', 'observacoes',
] as const;

function escaparCsv(valor: string): string {
  return /[";\n\r]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor;
}

export interface ClienteCsv {
  nome: string;
  email: string | null;
  telefone: string | null;
  dataNascimento: string | null;
  sexo: Sexo;
  alturaCm: number | null;
  etapa: Etapa;
  etiquetas: string[];
  observacoes: string | null;
}

/** Exporta em CSV com ';' (abre direto no Excel pt-BR), BOM p/ acentos. */
export function gerarCsvClientes(clientes: ClienteCsv[]): string {
  const linhas = [CSV_COLUNAS.join(';')];
  for (const c of clientes) {
    linhas.push([
      c.nome,
      c.email ?? '',
      c.telefone ?? '',
      c.dataNascimento ?? '',
      c.sexo,
      c.alturaCm === null ? '' : String(c.alturaCm),
      c.etapa,
      c.etiquetas.join('|'),
      c.observacoes ?? '',
    ].map(escaparCsv).join(';'));
  }
  return '\uFEFF' + linhas.join('\r\n') + '\r\n';
}

/** Parser CSV com aspas/escape; detecta ';' ou ',' pelo cabeçalho. */
export function parseCsv(texto: string): string[][] {
  const limpo = texto.replace(/^\uFEFF/, '');
  const primeiraLinha = limpo.split(/\r?\n/, 1)[0] ?? '';
  const delim = primeiraLinha.includes(';') ? ';' : ',';
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let emAspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const ch = limpo[i];
    if (emAspas) {
      if (ch === '"') {
        if (limpo[i + 1] === '"') { campo += '"'; i++; }
        else emAspas = false;
      } else campo += ch;
    } else if (ch === '"') {
      emAspas = true;
    } else if (ch === delim) {
      linha.push(campo); campo = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && limpo[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
      linha = [];
    } else campo += ch;
  }
  linha.push(campo);
  if (linha.some((c) => c.trim() !== '')) linhas.push(linha);
  return linhas;
}

export interface LinhaImportacao {
  linha: number; // número da linha no arquivo (cabeçalho = 1)
  dados: ClienteInput;
}
export interface LinhaRejeitada {
  linha: number;
  motivos: string[];
}

/**
 * Lê o CSV de importação: cabeçalho obrigatório com ao menos "nome".
 * Linhas inválidas ou com e-mail repetido dentro do arquivo são rejeitadas
 * com motivo, sem derrubar as demais.
 */
export function lerCsvImportacao(texto: string): {
  validas: LinhaImportacao[];
  rejeitadas: LinhaRejeitada[];
  erroCabecalho: string | null;
} {
  const linhas = parseCsv(texto);
  if (linhas.length === 0) {
    return { validas: [], rejeitadas: [], erroCabecalho: 'Arquivo vazio' };
  }
  const cabecalho = linhas[0].map((c) => chave(c));
  if (!cabecalho.includes('nome')) {
    return {
      validas: [],
      rejeitadas: [],
      erroCabecalho: `Cabeçalho sem a coluna "nome". Colunas esperadas: ${CSV_COLUNAS.join(', ')}`,
    };
  }
  const validas: LinhaImportacao[] = [];
  const rejeitadas: LinhaRejeitada[] = [];
  const emailsVistos = new Set<string>();
  for (let i = 1; i < linhas.length; i++) {
    const bruto: Record<string, string> = {};
    cabecalho.forEach((col, idx) => { bruto[col] = linhas[i][idx] ?? ''; });
    const res = validarCliente(bruto);
    if (!res.ok) {
      rejeitadas.push({ linha: i + 1, motivos: res.motivos });
      continue;
    }
    if (res.dados.email) {
      if (emailsVistos.has(res.dados.email)) {
        rejeitadas.push({ linha: i + 1, motivos: [`e-mail repetido no arquivo: ${res.dados.email}`] });
        continue;
      }
      emailsVistos.add(res.dados.email);
    }
    validas.push({ linha: i + 1, dados: res.dados });
  }
  return { validas, rejeitadas, erroCabecalho: null };
}
