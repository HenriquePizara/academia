// Uso: npx tsx tests/ficha-units.ts
import {
  alertasFicha, formatarDataBR, frequenciaExecucoes, ordenarTimeline,
  planoVigente, podeVerFichaCompleta, treinoVigente,
} from '../src/lib/ficha';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

// Timeline: mais recente primeiro, inválidos fora, limite respeitado
const tl = ordenarTimeline([
  { tipo: 'execucao', data: '2026-12-10', titulo: 'Treino A' },
  { tipo: 'avaliacao', data: '2026-12-18', titulo: 'Avaliação' },
  { tipo: 'diario', data: '2026-12-18T10:00:00.000Z', titulo: 'Diário' },
  { tipo: 'x', data: 'sem-data', titulo: 'Inválido' },
  { tipo: 'x', data: '2026-12-01', titulo: '  ' },
], 2);
check('timeline ordenada desc com limite', tl.length === 2 && tl[0].titulo === 'Diário' && tl[1].titulo === 'Avaliação');
check('timeline vazia', ordenarTimeline([]).length === 0);

// Vigentes
const d = (s: string) => new Date(`${s}T12:00:00Z`);
check('dieta vigente = ativa mais recente',
  planoVigente([
    { id: 'velha', ativo: true, createdAt: d('2026-11-01') },
    { id: 'nova', ativo: true, createdAt: d('2026-12-01') },
    { id: 'inativa', ativo: false, createdAt: d('2026-12-10') },
  ])?.id === 'nova');
check('sem plano ativo = null',
  planoVigente([{ id: 'a', ativo: false, createdAt: d('2026-12-01') }]) === null);
check('treino vigente = mais recente',
  treinoVigente([
    { id: 'a', createdAt: d('2026-11-01') }, { id: 'b', createdAt: d('2026-12-15') },
  ])?.id === 'b');
check('sem treino = null', treinoVigente([]) === null);

// Frequência
const freq = frequenciaExecucoes([
  { dataExecucao: '2026-12-19', concluido: true },
  { dataExecucao: '2026-12-14', concluido: true },
  { dataExecucao: '2026-12-01', concluido: true },
  { dataExecucao: '2026-11-01', concluido: true },
  { dataExecucao: '2026-12-18', concluido: false },
], '2026-12-19');
check('frequência 7/30 dias e última sessão',
  freq.ultimos7Dias === 2 && freq.ultimos30Dias === 3
  && freq.totalConcluidas === 4 && freq.ultimaSessao === '2026-12-19');

// Regra mais restritiva
const base = { role: 'personal' as const, userId: 'p1', etapaResponsavelId: null };
check('admin vê tudo', podeVerFichaCompleta({
  role: 'admin', userId: 'a', clientePersonalId: 'p2', etapaResponsavelId: null, alunoPersonalId: 'p2',
}));
check('personal dono das duas metades vê', podeVerFichaCompleta({
  ...base, clientePersonalId: 'p1', alunoPersonalId: 'p1',
}));
check('cliente dele mas aluno de outro personal: barrado', !podeVerFichaCompleta({
  ...base, clientePersonalId: 'p1', alunoPersonalId: 'p2',
}));
check('cliente de outro mas aluno dele: barrado', !podeVerFichaCompleta({
  ...base, clientePersonalId: 'p2', alunoPersonalId: 'p1',
}));
check('sem personal nas duas metades: visível (regra atual)', podeVerFichaCompleta({
  ...base, clientePersonalId: null, alunoPersonalId: null,
}));
check('cliente sem login: basta visibilidade do cliente', podeVerFichaCompleta({
  ...base, clientePersonalId: 'p1', alunoPersonalId: undefined,
}));
check('etapa dele + aluno sem personal: visível', podeVerFichaCompleta({
  ...base, clientePersonalId: 'p2', etapaResponsavelId: 'p1', alunoPersonalId: null,
}));
check('aluno nunca usa rota do treinador', !podeVerFichaCompleta({
  role: 'aluno', userId: 'x', clientePersonalId: null, etapaResponsavelId: null, alunoPersonalId: null,
}));

// Alertas
const semNada = alertasFicha({
  temLogin: false, temAnamnese: false, temTreino: false, temDietaAtiva: false,
  temAvaliacao: false, entregasPendentes: 2, transacoesVencidas: null,
});
check('alertas sem login e sem financeiro (null não alerta)',
  semNada.some((a) => a.codigo === 'sem_login')
  && !semNada.some((a) => a.codigo === 'inadimplencia')
  && !semNada.some((a) => a.codigo === 'sem_anamnese'));
const completo = alertasFicha({
  temLogin: true, temAnamnese: true, temTreino: true, temDietaAtiva: true,
  temAvaliacao: true, entregasPendentes: 0, transacoesVencidas: 1,
});
check('só inadimplência alerta na ficha completa',
  completo.length === 1 && completo[0].codigo === 'inadimplencia');

check('data BR', formatarDataBR('2026-12-19') === '19/12/2026'
  && formatarDataBR(null) === '—' && formatarDataBR('lixo') === '—');

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
