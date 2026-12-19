// Fase B (WebDiet) — regras puras de nutrição/prescrição, sem banco:
// TMB (Mifflin-St Jeor e Harris-Benedict), meta energética e macros,
// macros por gramas (com fibra), busca sem acento e substitutos
// equivalentes. Queries em nutricao-queries.ts.
import { parseNumero } from './prescricao';

export const EQUACOES = ['MIFFLIN', 'HARRIS'] as const;
export type Equacao = (typeof EQUACOES)[number];
export const EQUACAO_LABEL: Record<Equacao, string> = {
  MIFFLIN: 'Mifflin-St Jeor',
  HARRIS: 'Harris-Benedict',
};

export const OBJETIVOS = ['DEFICIT', 'MANUTENCAO', 'SUPERAVIT'] as const;
export type Objetivo = (typeof OBJETIVOS)[number];
export const OBJETIVO_LABEL: Record<Objetivo, string> = {
  DEFICIT: 'Déficit (perder gordura)',
  MANUTENCAO: 'Manutenção',
  SUPERAVIT: 'Superávit (ganhar massa)',
};
// Ajuste padrão sobre o gasto total, editável no formulário.
export const AJUSTE_PADRAO: Record<Objetivo, number> = {
  DEFICIT: -500,
  MANUTENCAO: 0,
  SUPERAVIT: 300,
};

export const FATORES_ATIVIDADE = [
  { valor: 1.2, label: 'Sedentário (1,20)' },
  { valor: 1.375, label: 'Leve — 1 a 3x/semana (1,375)' },
  { valor: 1.55, label: 'Moderado — 3 a 5x/semana (1,55)' },
  { valor: 1.725, label: 'Intenso — 6 a 7x/semana (1,725)' },
  { valor: 1.9, label: 'Atleta / trabalho físico (1,90)' },
] as const;

export type SexoCalculo = 'MASCULINO' | 'FEMININO';

/** Idade completa em anos a partir da data de nascimento ISO. */
export function idadeDe(dataNascimento: string | null, hoje = new Date()): number | null {
  if (!dataNascimento || !/^\d{4}-\d{2}-\d{2}$/.test(dataNascimento)) return null;
  const [a, m, d] = dataNascimento.split('-').map(Number);
  let idade = hoje.getFullYear() - a;
  const mes = hoje.getMonth() + 1;
  if (mes < m || (mes === m && hoje.getDate() < d)) idade--;
  return idade >= 10 && idade <= 100 ? idade : null;
}

/** TMB em kcal/dia. Mifflin-St Jeor ou Harris-Benedict (revisada). */
export function tmb(
  equacao: Equacao, sexo: SexoCalculo, pesoKg: number, alturaCm: number, idade: number,
): number {
  const base = equacao === 'MIFFLIN'
    ? 10 * pesoKg + 6.25 * alturaCm - 5 * idade + (sexo === 'MASCULINO' ? 5 : -161)
    : sexo === 'MASCULINO'
      ? 88.362 + 13.397 * pesoKg + 4.799 * alturaCm - 5.677 * idade
      : 447.593 + 9.247 * pesoKg + 3.098 * alturaCm - 4.33 * idade;
  return Math.round(base);
}

export interface MetaEnergetica {
  tmbKcal: number;
  gastoTotalKcal: number;
  metaKcal: number;
  proteinaG: number;
  carboG: number;
  gorduraG: number;
  fibraG: number;
  proteinaGkg: number;
  gorduraGkg: number;
  carboGkg: number;
}

/**
 * Meta completa: gasto = TMB × fator; meta = gasto + ajuste do objetivo
 * (piso de segurança 1200 kcal). Proteína e gordura por g/kg; o carbo
 * fecha o restante das kcal. Fibra: 14 g por 1000 kcal (mín. 25 g).
 */
export function calcularMeta(input: {
  equacao: Equacao;
  sexo: SexoCalculo;
  pesoKg: number;
  alturaCm: number;
  idade: number;
  fatorAtividade: number;
  objetivo: Objetivo;
  ajusteKcal?: number | null;
  proteinaGkg?: number | null;
  gorduraGkg?: number | null;
}): MetaEnergetica {
  const tmbKcal = tmb(input.equacao, input.sexo, input.pesoKg, input.alturaCm, input.idade);
  const gastoTotalKcal = Math.round(tmbKcal * input.fatorAtividade);
  const ajuste = input.ajusteKcal ?? AJUSTE_PADRAO[input.objetivo];
  const metaKcal = Math.max(1200, gastoTotalKcal + ajuste);
  const proteinaGkg = input.proteinaGkg ?? (input.objetivo === 'DEFICIT' ? 2.2 : 2.0);
  const gorduraGkg = input.gorduraGkg ?? 0.8;
  const proteinaG = Math.round(proteinaGkg * input.pesoKg);
  const gorduraG = Math.round(gorduraGkg * input.pesoKg);
  const carboG = Math.max(0, Math.round((metaKcal - proteinaG * 4 - gorduraG * 9) / 4));
  const fibraG = Math.max(25, Math.round((metaKcal / 1000) * 14));
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    tmbKcal, gastoTotalKcal, metaKcal, proteinaG, carboG, gorduraG, fibraG,
    proteinaGkg: r2(proteinaGkg), gorduraGkg: r2(gorduraGkg),
    carboGkg: r2(carboG / input.pesoKg),
  };
}

export interface MacrosFibra {
  kcal: number; proteinaG: number; carboG: number; gorduraG: number; fibraG: number;
}

const num = (v: string | number | null | undefined) => parseNumero(v) ?? 0;
const r1 = (x: number) => Math.round(x * 10) / 10;

export interface AlimentoMacros {
  kcal: string | number;
  proteinaG: string | number;
  carboG: string | number;
  gorduraG: string | number;
  fibraG?: string | number | null;
  porcaoGramas?: number | null;
}

/** Macros de um item por gramas (base = porção de referência, ex. 100 g). */
export function macrosPorGramas(alimento: AlimentoMacros, gramas: number): MacrosFibra {
  const base = alimento.porcaoGramas && alimento.porcaoGramas > 0 ? alimento.porcaoGramas : 100;
  const f = gramas / base;
  return {
    kcal: r1(num(alimento.kcal) * f),
    proteinaG: r1(num(alimento.proteinaG) * f),
    carboG: r1(num(alimento.carboG) * f),
    gorduraG: r1(num(alimento.gorduraG) * f),
    fibraG: r1(num(alimento.fibraG) * f),
  };
}

export function somarMacrosFibra(itens: MacrosFibra[]): MacrosFibra {
  return {
    kcal: r1(itens.reduce((a, i) => a + i.kcal, 0)),
    proteinaG: r1(itens.reduce((a, i) => a + i.proteinaG, 0)),
    carboG: r1(itens.reduce((a, i) => a + i.carboG, 0)),
    gorduraG: r1(itens.reduce((a, i) => a + i.gorduraG, 0)),
    fibraG: r1(itens.reduce((a, i) => a + i.fibraG, 0)),
  };
}

/** Minúsculas sem acento, para busca de alimento/exercício. */
export function normalizarBusca(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function combinaBusca(nome: string, termo: string): boolean {
  const t = normalizarBusca(termo);
  if (!t) return true;
  const n = normalizarBusca(nome);
  return t.split(/\s+/).every((parte) => n.includes(parte));
}

export interface Substituto {
  alimentoId: string;
  nome: string;
  gramas: number;
  kcal: number;
}

/**
 * Equivalentes de um item: mesma categoria, gramas ajustadas para manter
 * as kcal do item original (teto/floor de bom senso), ordenados pela
 * proximidade de proteína. Sem categoria, usa proximidade de kcal/100 g.
 */
export function substitutosEquivalentes(
  original: AlimentoMacros & { id: string; categoria?: string | null },
  gramasOriginal: number,
  candidatos: Array<AlimentoMacros & { id: string; nome: string; categoria?: string | null }>,
  limite = 5,
): Substituto[] {
  const kcalAlvo = macrosPorGramas(original, gramasOriginal).kcal;
  const protAlvo = macrosPorGramas(original, gramasOriginal).proteinaG;
  if (kcalAlvo <= 0) return [];
  return candidatos
    .filter((c) => c.id !== original.id && num(c.kcal) > 0)
    .filter((c) => !original.categoria || !c.categoria || c.categoria === original.categoria)
    .map((c) => {
      const base = c.porcaoGramas && c.porcaoGramas > 0 ? c.porcaoGramas : 100;
      const gramas = Math.round((kcalAlvo / num(c.kcal)) * base);
      const macros = macrosPorGramas(c, gramas);
      return {
        alimentoId: c.id, nome: c.nome, gramas, kcal: macros.kcal,
        _dist: Math.abs(macros.proteinaG - protAlvo),
      };
    })
    .filter((s) => s.gramas >= 10 && s.gramas <= 600)
    .sort((a, b) => a._dist - b._dist)
    .slice(0, limite)
    .map(({ _dist, ...s }) => s);
}

/** Percentual da meta atingido (0–999); null sem meta. */
export function pctDaMeta(total: number, meta: number | null | undefined): number | null {
  if (!meta || meta <= 0) return null;
  return Math.round((total / meta) * 100);
}

export const FAVORITO_TIPOS = ['DIETA', 'TREINO', 'MODELO', 'ALIMENTO', 'RECEITA'] as const;
export type FavoritoTipo = (typeof FAVORITO_TIPOS)[number];
export const isFavoritoTipo = (v: unknown): v is FavoritoTipo =>
  typeof v === 'string' && (FAVORITO_TIPOS as readonly string[]).includes(v);
