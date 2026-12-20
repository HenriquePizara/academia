// Integração Fase E (operação de academia) em PostgreSQL descartável.
// Uso: DATABASE_URL=<local descartável> npx tsx tests/operacao-integracao.ts
// Aplica todas as migrations num banco vazio e exercita check-in/
// frequência, turmas/horários/capacidade/espera, presença por aula,
// progressão de cargas/PR, ranking opt-in/pontos, estatísticas e
// isolamento tenant/papéis. NUNCA produção.
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1/.test(url)) {
  console.error('DATABASE_URL precisa ser de um PostgreSQL local descartável');
  process.exit(2);
}

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const sql = postgres(url, { max: 1 });
const arquivos = readdirSync('drizzle').filter((f) => f.endsWith('.sql')).sort();
console.log('migrations:', arquivos.join(', '));
for (const arquivo of arquivos) {
  for (const stmt of readFileSync(`drizzle/${arquivo}`, 'utf8').split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migration 0015 aplicada', arquivos.some((f) => f.startsWith('0015')));
const [totalTabelas] = await sql`
  select count(*)::int c from information_schema.tables where table_schema = 'public'`;
check('76 tabelas no total', totalTabelas.c === 76);

const hojeISO = new Date().toISOString().slice(0, 10);
const dia = (offset: number) => {
  const d = new Date(`${hojeISO}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const alunoA2 = await usuario(acadA.id, 'aluno2@a.com', 'João Souza', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
async function cliente(academiaId: string, userId: string, nome: string, email: string) {
  const [row] = await sql`
    insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
    values (${academiaId}, ${userId}, ${personalA}, ${nome}, ${email}, 'EM_ACOMPANHAMENTO')
    returning id`;
  return row.id as string;
}
const clienteMaria = await cliente(acadA.id, alunoA, 'Maria Silva', 'maria@a.com');
const clienteJoao = await cliente(acadA.id, alunoA2, 'João Souza', 'joao@a.com');
const [exercicio] = await sql`
  insert into exercicios (academia_id, nome, grupo_muscular, owner_id)
  values (${acadA.id}, 'Supino reto', 'peito', ${personalA}) returning id`;
// Adesão p/ pontos: treino no diário + check de meta hoje
await sql`
  insert into diario_registros (academia_id, cliente_id, autor_id, data, treino_feito)
  values (${acadA.id}, ${clienteMaria}, ${alunoA}, ${hojeISO}, true)`;
const [meta] = await sql`
  insert into metas (academia_id, cliente_id, autor_id, titulo, tipo)
  values (${acadA.id}, ${clienteMaria}, ${personalA}, 'Água', 'AGUA') returning id`;
await sql`
  insert into meta_checks (academia_id, meta_id, cliente_id, autor_id, data, feito)
  values (${acadA.id}, ${meta.id}, ${clienteMaria}, ${alunoA}, ${hojeISO}, true)`;
await sql.end();

const oq = await import('../src/lib/operacao-queries');
const userA = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A' };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id, nome: 'Personal B' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };

// Check-in idempotente + frequência + isolamento
const ck1 = await oq.registrarCheckin(userAluno, clienteMaria, {}, 'ALUNO');
check('checkin aluno hoje', Boolean(ck1 && !ck1.jaExistia && ck1.checkin.origem === 'ALUNO'));
const ck2 = await oq.registrarCheckin(userA, clienteMaria, {});
check('checkin duplicado idempotente', Boolean(ck2 && ck2.jaExistia));
await oq.registrarCheckin(userA, clienteMaria, { data: dia(-2) });
check('checkin outro tenant null',
  await oq.registrarCheckin(userB, clienteMaria, {}) === null);
let lancou = false;
try { await oq.registrarCheckin(userA, clienteMaria, { data: dia(1) }); } catch { lancou = true; }
check('checkin futuro recusa', lancou);
const freq = await oq.frequenciaCliente(userA, clienteMaria);
check('frequencia semana/mes/total',
  Boolean(freq && freq.frequencia.hoje && freq.frequencia.total === 2
    && freq.frequencia.ultimos30d === 2));
check('frequencia outro tenant null', await oq.frequenciaCliente(userB, clienteMaria) === null);

// Turma + horário + capacidade/espera/promoção
const turma = await oq.criarTurma(userA, {
  nome: 'Funcional 18h', modalidade: 'Funcional', capacidade: 1, instrutorId: personalA,
});
check('turma criada com capacidade', turma.capacidade === 1 && turma.instrutorId === personalA);
const horario = await oq.adicionarHorarioTurma(userA, turma.id,
  { diaSemana: 1, horaInicio: '18:00', horaFim: '19:00' });
check('horario adicionado', Boolean(horario && horario.horaInicio === '18:00'));
lancou = false;
try {
  await oq.adicionarHorarioTurma(userA, turma.id, { diaSemana: 1, horaInicio: '18:00' });
} catch { lancou = true; }
check('horario duplicado recusa', lancou);
check('horario outro tenant null',
  await oq.adicionarHorarioTurma(userB, turma.id, { diaSemana: 2, horaInicio: '07:00' }) === null);
const mat1 = await oq.matricularCliente(userA, turma.id, clienteMaria);
check('matricula ativa com vaga', mat1?.matricula.status === 'ATIVA');
const mat2 = await oq.matricularCliente(userA, turma.id, clienteJoao);
check('matricula espera lotada', mat2?.matricula.status === 'ESPERA');
const turmasLista = await oq.listarTurmas(userA);
check('turma lotada sem vagas',
  turmasLista[0].lotada && turmasLista[0].vagas === 0
  && turmasLista[0].horarios.length === 1);
check('turmas outro tenant vazias', (await oq.listarTurmas(userB)).length === 0);
const cancel = await oq.cancelarMatricula(userA, turma.id, clienteMaria);
check('cancelar promove espera', Boolean(cancel && cancel.promovidas === 1));
const matriculas = await oq.matriculasDaTurma(userA, turma.id);
check('espera virou ativa', Boolean(matriculas
  && matriculas.matriculas.find((m) => m.clienteId === clienteJoao)?.status === 'ATIVA'));
// Maria volta (agora espera, turma cheia com João)
const mat3 = await oq.matricularCliente(userA, turma.id, clienteMaria);
check('rematricula espera', mat3?.matricula.status === 'ESPERA');
// Aumentar capacidade promove
await oq.atualizarTurma(userA, turma.id, { capacidade: 2 });
const matriculas2 = await oq.matriculasDaTurma(userA, turma.id);
check('capacidade maior promove espera', Boolean(matriculas2
  && matriculas2.matriculas.every((m) => m.status === 'ATIVA')));

// Presença por aula gera check-in do dia
const lista0 = await oq.listaPresenca(userA, turma.id, hojeISO);
check('lista presenca sem marcacao',
  Boolean(lista0 && lista0.lista.length === 2 && lista0.semMarcacao === 2));
await oq.marcarPresenca(userA, turma.id, clienteJoao, hojeISO, true);
await oq.marcarPresenca(userA, turma.id, clienteMaria, hojeISO, false);
const lista1 = await oq.listaPresenca(userA, turma.id, hojeISO);
check('lista presenca marcada',
  Boolean(lista1 && lista1.presentes === 1 && lista1.faltas === 1));
const freqJoao = await oq.frequenciaCliente(userA, clienteJoao);
check('presenca gerou checkin', Boolean(freqJoao && freqJoao.frequencia.hoje));
lancou = false;
try { await oq.marcarPresenca(userB, turma.id, clienteJoao, hojeISO, true); } catch { lancou = true; }
check('presenca outro tenant nao marca',
  await oq.marcarPresenca(userB, turma.id, clienteJoao, hojeISO, true) === null || lancou);

// Progressão de cargas / PR
const carga1 = await oq.registrarCarga(userAluno, clienteMaria, exercicio.id,
  { cargaKg: 60, repeticoes: 10, series: 3, data: dia(-7) });
check('primeira carga eh pr', Boolean(carga1 && carga1.novoPr && carga1.prAnteriorKg === null));
const carga2 = await oq.registrarCarga(userAluno, clienteMaria, exercicio.id,
  { cargaKg: 70, repeticoes: 8, series: 3, data: dia(-1) });
check('carga maior novo pr', Boolean(carga2 && carga2.novoPr && carga2.prAnteriorKg === 60));
const carga3 = await oq.registrarCarga(userA, clienteMaria, exercicio.id,
  { cargaKg: 65, repeticoes: 8, series: 3 });
check('carga menor nao eh pr', Boolean(carga3 && !carga3.novoPr));
check('carga outro tenant null',
  await oq.registrarCarga(userB, clienteMaria, exercicio.id, { cargaKg: 100 }) === null);
const prog = await oq.progressaoCliente(userA, clienteMaria);
check('progressao pr e evolucao', Boolean(prog && prog.exercicios.length === 1
  && prog.exercicios[0].pr?.cargaKg === 70
  && prog.exercicios[0].evolucaoKg === 5
  && prog.exercicios[0].totalRegistros === 3));

// Ranking opt-in + pontos derivados
const pontosAntes = await oq.pontosCliente(userAluno, clienteMaria);
check('pontos derivados maria', Boolean(pontosAntes
  && pontosAntes.contagens.checkins === 2
  && pontosAntes.contagens.treinosDiario === 1
  && pontosAntes.contagens.checksMeta === 1
  && pontosAntes.contagens.registrosCarga === 3
  && pontosAntes.contagens.novosPrs === 2
  && pontosAntes.total === 2 * 10 + 5 + 5 + 3 * 2 + 2 * 15));
const rankingVazio = await oq.rankingTenant(userA);
check('ranking sem optin vazio', rankingVazio.ranking.length === 0);
await oq.definirRankingOptin(userAluno, clienteMaria, true);
await oq.definirRankingOptin(userA, clienteJoao, true);
const ranking = await oq.rankingTenant(userAluno);
check('ranking optin ordenado', ranking.ranking.length === 2
  && ranking.ranking[0].nome === 'Maria Silva'
  && ranking.ranking[0].posicao === 1);
check('ranking outro tenant vazio', (await oq.rankingTenant(userB)).ranking.length === 0);

// Painel + visão do aluno + resumo da ficha
const painel = await oq.painelOperacao(userA);
check('painel estatisticas', painel.estatisticas.turmasAtivas === 1
  && painel.estatisticas.checkinsHoje === 2
  && painel.estatisticas.percentualPresenca30d === 50
  && painel.clientes.length === 2);
lancou = false;
try { await oq.painelOperacao(userAluno); } catch { lancou = true; }
check('aluno nao ve painel operacao', lancou);
const visaoAluno = await oq.operacaoAluno(userAluno, clienteMaria);
check('visao aluno completa', Boolean(visaoAluno
  && visaoAluno.frequencia?.hoje
  && visaoAluno.turmas[0].minhaMatricula === 'ATIVA'
  && visaoAluno.pontos?.total === pontosAntes!.total
  && visaoAluno.ranking.ranking.length === 2));
const resumo = await oq.resumoOperacaoCliente(userA, clienteMaria);
check('resumo ficha operacao', Boolean(resumo
  && resumo.frequencia?.total === 2
  && resumo.turmas.length === 1
  && resumo.prs.length === 1 && resumo.prs[0].cargaKg === 70
  && resumo.pontos?.rankingOptin === true));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
