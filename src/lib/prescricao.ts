// Fase 3 prescrição — regras puras (validação e cálculos), sem banco.
// As queries ficam em prescricao-queries.ts; aqui só entra número/texto.

export const ARQUIVO_TIPOS = ['FOTO', 'EXAME'] as const;
export type ArquivoTipo = (typeof ARQUIVO_TIPOS)[number];
export const ARQUIVO_LABEL: Record<ArquivoTipo, string> = {
  FOTO: 'Foto de evolução',
  EXAME: 'Exame',
};

export const REGISTRO_TIPOS = [
  'alimento', 'plano_alimentar', 'refeicao', 'refeicao_alimento',
  'plano_cardio', 'avaliacao', 'arquivo', 'feedback', 'diario', 'nota',
] as const;
export type RegistroTipo = (typeof REGISTRO_TIPOS)[number];
export const isRegistroTipo = (v: unknown): v is RegistroTipo =>
  typeof v === 'string' && (REGISTRO_TIPOS as readonly string[]).includes(v);

/** "1,5" / "1.5" / 2 -> número; vazio/inválido -> null. */
export function parseNumero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Número dentro da faixa (inclusive); fora ou inválido -> null. */
export function numeroNaFaixa(v: unknown, min: number, max: number): number | null {
  const n = parseNumero(v);
  return n !== null && n >= min && n <= max ? n : null;
}

export function inteiroNaFaixa(v: unknown, min: number, max: number): number | null {
  const n = numeroNaFaixa(v, min, max);
  return n === null ? null : Math.round(n);
}

/** Data ISO válida (aaaa-mm-dd) ou null. Aceita também dd/mm/aaaa. */
export function parseData(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  let s = v.trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) s = `${br[3]}-${br[2]}-${br[1]}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

/** "7:30"/"07:30" -> "07:30"; inválido -> null. */
export function parseHorario(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

export function textoLimpo(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().slice(0, max);
  return s ? s : null;
}

export function urlValida(v: unknown): string | null {
  const s = textoLimpo(v, 2000);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? s : null;
  } catch { return null; }
}

export interface Macros { kcal: number; proteinaG: number; carboG: number; gorduraG: number; fibraG: number }

const num = (v: string | number | null | undefined) => parseNumero(v) ?? 0;

/** Macros de um item: macros da porção × quantidade de porções. */
export function macrosDoItem(
  alimento: { kcal: string | number; proteinaG: string | number; carboG: string | number; gorduraG: string | number; fibraG?: string | number | null },
  quantidade: string | number,
): Macros {
  const q = num(quantidade);
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    kcal: r(num(alimento.kcal) * q),
    proteinaG: r(num(alimento.proteinaG) * q),
    carboG: r(num(alimento.carboG) * q),
    gorduraG: r(num(alimento.gorduraG) * q),
    fibraG: r(num(alimento.fibraG) * q),
  };
}

export function somarMacros(itens: Macros[]): Macros {
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    kcal: r(itens.reduce((a, i) => a + i.kcal, 0)),
    proteinaG: r(itens.reduce((a, i) => a + i.proteinaG, 0)),
    carboG: r(itens.reduce((a, i) => a + i.carboG, 0)),
    gorduraG: r(itens.reduce((a, i) => a + i.gorduraG, 0)),
    fibraG: r(itens.reduce((a, i) => a + (i.fibraG ?? 0), 0)),
  };
}

/** IMC a partir de peso (kg) e altura (cm); null sem os dois. */
export function imc(pesoKg: unknown, alturaCm: unknown): number | null {
  const p = numeroNaFaixa(pesoKg, 20, 400);
  const a = numeroNaFaixa(alturaCm, 50, 260);
  if (p === null || a === null) return null;
  return Math.round((p / ((a / 100) ** 2)) * 10) / 10;
}

/** Variação entre a avaliação mais recente e a anterior (peso/gordura). */
export function variacao(atual: unknown, anterior: unknown): number | null {
  const a = parseNumero(atual), b = parseNumero(anterior);
  if (a === null || b === null) return null;
  return Math.round((a - b) * 10) / 10;
}
