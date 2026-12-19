// Fase A — ficha única do aluno: regras puras (sem banco).
// A ficha junta as duas metades do aluno: `clientes` (CRM/prescrição/
// financeiro) e `users` papel aluno (anamnese/treinos/execuções), ligadas
// por clientes.user_id. Sem tabela nova: histórico é timeline derivada dos
// eventos datados que já existem. Queries em ficha-queries.ts.

export type FichaRole = 'admin' | 'personal' | 'aluno';

export interface EventoTimeline {
  tipo: string;
  /** Data ISO (aaaa-mm-dd) ou timestamp ISO. */
  data: string;
  titulo: string;
  detalhe?: string | null;
}

const dataValida = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d);

/** Timeline ordenada da mais recente para a mais antiga, com limite. */
export function ordenarTimeline(
  eventos: EventoTimeline[],
  limite = 50,
): EventoTimeline[] {
  return eventos
    .filter((e) => dataValida(e.data) && e.titulo.trim().length > 0)
    .sort((a, b) =>
      b.data.localeCompare(a.data)
      || a.tipo.localeCompare(b.tipo)
      || a.titulo.localeCompare(b.titulo))
    .slice(0, Math.max(0, limite));
}

type Datado = { createdAt: Date | string };
const instante = (v: Date | string) =>
  (v instanceof Date ? v.getTime() : new Date(v).getTime()) || 0;

/**
 * Registro vigente = ativo mais recente; sem nenhum ativo, null.
 * (Planos de dieta/cardio têm `ativo`, mas sem unicidade no banco.)
 */
export function planoVigente<T extends Datado & { ativo: boolean }>(
  planos: T[],
): T | null {
  const ativos = planos.filter((p) => p.ativo);
  if (ativos.length === 0) return null;
  return [...ativos].sort((a, b) => instante(b.createdAt) - instante(a.createdAt))[0];
}

/**
 * Treino vigente = ativo mais recente (flag `ativo` da Fase B; registros
 * antigos sem a flag contam como ativos).
 */
export function treinoVigente<T extends Datado & { ativo?: boolean }>(treinos: T[]): T | null {
  const ativos = treinos.filter((t) => t.ativo !== false);
  if (ativos.length === 0) return null;
  return [...ativos].sort((a, b) => instante(b.createdAt) - instante(a.createdAt))[0];
}

export interface Frequencia {
  totalConcluidas: number;
  ultimos7Dias: number;
  ultimos30Dias: number;
  ultimaSessao: string | null;
}

export function frequenciaExecucoes(
  execucoes: { dataExecucao: string; concluido: boolean }[],
  hojeISO: string,
): Frequencia {
  const concluidas = execucoes
    .filter((e) => e.concluido && dataValida(e.dataExecucao))
    .map((e) => e.dataExecucao.slice(0, 10))
    .sort((a, b) => b.localeCompare(a));
  const limite = (dias: number) => {
    const d = new Date(`${hojeISO}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (dias - 1));
    return d.toISOString().slice(0, 10);
  };
  const l7 = limite(7);
  const l30 = limite(30);
  return {
    totalConcluidas: concluidas.length,
    ultimos7Dias: concluidas.filter((d) => d >= l7 && d <= hojeISO).length,
    ultimos30Dias: concluidas.filter((d) => d >= l30 && d <= hojeISO).length,
    ultimaSessao: concluidas[0] ?? null,
  };
}

/**
 * Regra MAIS RESTRITIVA entre as duas metades (decisão da Fase A):
 * personal só vê a ficha completa se tiver visibilidade do cliente
 * (dele, sem personal ou etapa dele) E, havendo login vinculado, o aluno
 * também for visível para ele (dele ou sem personal). Admin vê tudo do
 * tenant. Aluno nunca usa esta rota (a dele é /app/ficha, pelo login).
 */
export function podeVerFichaCompleta(input: {
  role: FichaRole;
  userId: string;
  clientePersonalId: string | null;
  etapaResponsavelId: string | null;
  /** null = cliente sem login vinculado. */
  alunoPersonalId: string | null | undefined;
}): boolean {
  if (input.role === 'admin') return true;
  if (input.role !== 'personal') return false;
  const clienteVisivel =
    input.clientePersonalId === input.userId
    || input.clientePersonalId === null
    || input.etapaResponsavelId === input.userId;
  if (!clienteVisivel) return false;
  if (input.alunoPersonalId === undefined) return true; // sem login
  return input.alunoPersonalId === input.userId || input.alunoPersonalId === null;
}

export interface AlertaFicha {
  codigo: string;
  texto: string;
  nivel: 'atencao' | 'info';
}

export function alertasFicha(input: {
  temLogin: boolean;
  temAnamnese: boolean;
  temTreino: boolean;
  temDietaAtiva: boolean;
  temAvaliacao: boolean;
  entregasPendentes: number;
  /** null = sem permissão de financeiro (não alertar o que não se vê). */
  transacoesVencidas: number | null;
}): AlertaFicha[] {
  const alertas: AlertaFicha[] = [];
  if (!input.temLogin) {
    alertas.push({
      codigo: 'sem_login',
      texto: 'Sem login vinculado: anamnese, treino e execuções aparecem quando o aluno tiver acesso.',
      nivel: 'info',
    });
  } else if (!input.temAnamnese) {
    alertas.push({ codigo: 'sem_anamnese', texto: 'Anamnese ainda não preenchida pelo aluno.', nivel: 'atencao' });
  }
  if (input.temLogin && !input.temTreino) {
    alertas.push({ codigo: 'sem_treino', texto: 'Nenhum treino prescrito para este aluno.', nivel: 'atencao' });
  }
  if (!input.temDietaAtiva) {
    alertas.push({ codigo: 'sem_dieta', texto: 'Sem plano alimentar ativo.', nivel: 'info' });
  }
  if (!input.temAvaliacao) {
    alertas.push({ codigo: 'sem_avaliacao', texto: 'Nenhuma avaliação física registrada.', nivel: 'info' });
  }
  if (input.entregasPendentes > 0) {
    alertas.push({
      codigo: 'entregas_pendentes',
      texto: `${input.entregasPendentes} entrega(s) pendente(s) no checklist.`,
      nivel: 'info',
    });
  }
  if (input.transacoesVencidas !== null && input.transacoesVencidas > 0) {
    alertas.push({
      codigo: 'inadimplencia',
      texto: `${input.transacoesVencidas} cobrança(s) vencida(s) em aberto.`,
      nivel: 'atencao',
    });
  }
  return alertas;
}

/** '2026-12-19' ou timestamp ISO -> '19/12/2026'; inválido -> '—'. */
export function formatarDataBR(valor: string | Date | null | undefined): string {
  if (!valor) return '—';
  const iso = valor instanceof Date ? valor.toISOString() : valor;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}
