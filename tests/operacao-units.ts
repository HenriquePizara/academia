// Uso: npx tsx tests/operacao-units.ts
import {
  PONTOS, agregarOperacao, calcularPontos, ehNovoPr, montarRanking,
  resumirFrequencia, resumirProgressao, statusMatriculaPorCapacidade,
  validarCarga, validarDataOperacao, validarHorarioTurma, validarTurma,
  volumeCarga,
} from '../src/lib/operacao';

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

const HOJE = '2026-12-19'; // sábado

// Turma / horário / capacidade
const turma = validarTurma({ nome: ' Funcional 18h ', modalidade: 'Funcional', capacidade: 15 });
check('turma valida normaliza', turma.nome === 'Funcional 18h' && turma.capacidade === 15 && turma.ativo);
check('turma capacidade padrao 20', validarTurma({ nome: 'Yoga' }).capacidade === 20);
lanca('turma sem nome lanca', () => validarTurma({ nome: '' }));
lanca('turma capacidade zero lanca', () => validarTurma({ nome: 'X', capacidade: 0 }));
lanca('turma capacidade fracionada lanca', () => validarTurma({ nome: 'X', capacidade: 2.5 }));
const horario = validarHorarioTurma({ diaSemana: 1, horaInicio: '18:30', horaFim: '19:30' });
check('horario valido', horario.diaSemana === 1 && horario.horaInicio === '18:30');
lanca('horario dia invalido lanca', () => validarHorarioTurma({ diaSemana: 7, horaInicio: '18:00' }));
lanca('horario fim antes do inicio lanca',
  () => validarHorarioTurma({ diaSemana: 1, horaInicio: '19:00', horaFim: '18:00' }));
check('matricula ativa com vaga', statusMatriculaPorCapacidade(14, 15) === 'ATIVA');
check('matricula espera lotada', statusMatriculaPorCapacidade(15, 15) === 'ESPERA');

// Data de operação
check('data vazia vira hoje', validarDataOperacao(null, HOJE) === HOJE);
lanca('data futura lanca', () => validarDataOperacao('2026-12-20', HOJE));
check('data BR aceita', validarDataOperacao('18/12/2026', HOJE) === '2026-12-18');
lanca('data invalida lanca', () => validarDataOperacao('2026-13-40', HOJE));

// Carga / PR / progressão
const carga = validarCarga({ cargaKg: 80, repeticoes: 8, series: 4 }, HOJE);
check('carga valida', carga.cargaKg === 80 && carga.data === HOJE);
lanca('carga negativa lanca', () => validarCarga({ cargaKg: -1 }, HOJE));
lanca('repeticoes fracionadas lancam', () => validarCarga({ cargaKg: 10, repeticoes: 2.5 }, HOJE));
check('volume carga x reps x series',
  volumeCarga({ data: HOJE, cargaKg: 80, repeticoes: 8, series: 4 }) === 2560);
const prog = resumirProgressao([
  { data: '2026-12-10', cargaKg: '90', repeticoes: 5, series: 3 },
  { data: '2026-11-01', cargaKg: '70', repeticoes: 10, series: 3 },
  { data: '2026-12-01', cargaKg: '85', repeticoes: 6, series: 3 },
  { data: '2026-12-15', cargaKg: '90', repeticoes: 8, series: 3 },
]);
check('pr maior carga', prog.pr?.cargaKg === 90 && prog.pr?.repeticoes === 8);
check('novos prs contados', prog.novosPrs === 3);
check('evolucao ultimo menos primeiro', prog.evolucaoKg === 20);
check('serie ordenada', prog.serie[0].data === '2026-11-01' && prog.serie.length === 4);
check('progressao vazia', resumirProgressao([]).pr === null);
check('eh novo pr', ehNovoPr(95, 90) && !ehNovoPr(90, 90) && ehNovoPr(50, null));

// Frequência (19/12/2026 sábado; semana seg 14/12 a hoje)
const freq = resumirFrequencia(
  ['2026-12-19', '2026-12-19', '2026-12-16', '2026-12-14', '2026-12-01', '2026-11-19'],
  HOJE,
);
check('frequencia deduplica dia', freq.total === 5 && freq.hoje);
check('frequencia semana atual', freq.semanaAtual === 3);
check('frequencia 7d e 30d', freq.ultimos7d === 3 && freq.ultimos30d === 4);
check('frequencia mes atual', freq.mesAtual === 4);
check('frequencia ultima presenca', freq.ultimaPresenca === '2026-12-19' && freq.diasSemVir === 0);
check('frequencia vazia', resumirFrequencia([], HOJE).ultimaPresenca === null);

// Pontos / ranking
const pontos = calcularPontos({
  checkins: 3, presencasTurma: 2, treinosDiario: 4,
  checksMeta: 5, registrosCarga: 6, novosPrs: 1,
});
check('pontos total', pontos.total ===
  3 * PONTOS.checkin + 2 * PONTOS.presencaTurma + 4 * PONTOS.treinoDiario
  + 5 * PONTOS.checkMeta + 6 * PONTOS.registroCarga + PONTOS.novoPr);
const ranking = montarRanking([
  { nome: 'Beto', pontos: 50 }, { nome: 'Ana', pontos: 80 },
  { nome: 'Caio', pontos: 50 }, { nome: 'Duda', pontos: 10 },
]);
check('ranking ordena e empata posicao',
  ranking[0].nome === 'Ana' && ranking[0].posicao === 1
  && ranking[1].posicao === 2 && ranking[2].posicao === 2
  && ranking[3].posicao === 4);

// Estatísticas de operação
const stats = agregarOperacao({
  checkinDatas: ['2026-12-19', '2026-12-19', '2026-12-18', '2026-11-25'],
  alunosComCheckin30d: 2, turmasAtivas: 3, matriculasAtivas: 40,
  matriculasEspera: 2, presencas30d: 18, faltas30d: 2,
  registrosCarga30d: 25, hojeISO: HOJE,
});
check('stats checkins hoje/7d/30d',
  stats.checkinsHoje === 2 && stats.checkins7d === 3 && stats.checkins30d === 4);
check('stats percentual presenca', stats.percentualPresenca30d === 90);
check('stats serie 8 semanas', stats.serieCheckinsSemanal.length === 8
  && stats.serieCheckinsSemanal[7].checkins === 3);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
