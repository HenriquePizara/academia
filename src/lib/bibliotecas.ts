// Fase 4 bibliotecas e conteúdo — regras puras (tipos e cálculos), sem
// banco. Queries em bibliotecas-queries.ts; validação de número/texto/data
// reaproveita os helpers da Fase 3 (prescricao.ts).
import { parseData, parseNumero } from './prescricao';

export const MODELO_TIPOS = ['TREINO', 'DIETA', 'CARDIO'] as const;
export type ModeloTipo = (typeof MODELO_TIPOS)[number];
export const MODELO_LABEL: Record<ModeloTipo, string> = {
  TREINO: 'Modelo de treino',
  DIETA: 'Modelo de dieta',
  CARDIO: 'Modelo de cardio',
};
export const isModeloTipo = (v: unknown): v is ModeloTipo =>
  typeof v === 'string' && (MODELO_TIPOS as readonly string[]).includes(v);

export const BIBLIOTECA_TIPOS = [
  'modelo', 'modelo_exercicio', 'modelo_refeicao', 'modelo_refeicao_alimento',
  'tecnica', 'curso', 'aula', 'grupo', 'grupo_membro',
  'desafio', 'desafio_participante',
] as const;
export type BibliotecaTipo = (typeof BIBLIOTECA_TIPOS)[number];
export const isBibliotecaTipo = (v: unknown): v is BibliotecaTipo =>
  typeof v === 'string' && (BIBLIOTECA_TIPOS as readonly string[]).includes(v);

/** Percentual do progresso na meta (0-100, arredondado); null sem meta. */
export function progressoPct(progresso: unknown, metaValor: unknown): number | null {
  const p = parseNumero(progresso);
  const m = parseNumero(metaValor);
  if (p === null || m === null || m <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((p / m) * 100)));
}

export type DesafioStatus = 'futuro' | 'ativo' | 'encerrado';

/** Situação do desafio pelas datas (sem datas = ativo). */
export function desafioStatus(
  inicio: string | null, fim: string | null, hoje: string,
): DesafioStatus {
  if (inicio && parseData(inicio) && hoje < inicio) return 'futuro';
  if (fim && parseData(fim) && hoje > fim) return 'encerrado';
  return 'ativo';
}

/** Período válido: fim não pode ser antes do início (quando os dois existem). */
export function periodoValido(inicio: string | null, fim: string | null): boolean {
  if (!inicio || !fim) return true;
  return fim >= inicio;
}
