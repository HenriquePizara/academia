// Integração Fase 4 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco_descartavel npx tsx tests/bibliotecas-integracao.ts
// Aplica as migrations 0000-0007 num banco vazio e exercita a biblioteca.
// NUNCA apontar para produção: o script recusa hosts que não sejam locais.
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
check('migration 0007 aplicada', arquivos.some((f) => f.startsWith('0007')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('modelos','modelo_treino_exercicios','modelo_refeicoes',
    'modelo_refeicao_alimentos','tecnicas','cursos','curso_aulas','grupos',
    'grupo_membros','desafios','desafio_participantes')`;
check('11 tabelas de biblioteca criadas', tabelas.length === 11);

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const adminA = await usuario(acadA.id, 'admin@a.com', 'Admin A', 'admin');
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const personalA2 = await usuario(acadA.id, 'personal2@a.com', 'Personal A2', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Aluno A', 'aluno');
const alunoA2 = await usuario(acadA.id, 'aluno2@a.com', 'Aluno A2', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = clienteRow.id as string;
const [cliente2Row] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA2}, ${personalA2}, 'João Souza', 'joao@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const cliente2Id = cliente2Row.id as string;
const [ex1] = await sql`
  insert into exercicios (academia_id, nome, grupo_muscular, owner_id)
  values (${acadA.id}, 'Supino reto', 'peito', ${personalA}) returning id`;
const [ex2] = await sql`
  insert into exercicios (academia_id, nome, grupo_muscular, owner_id)
  values (${acadA.id}, 'Agachamento', 'pernas', ${personalA}) returning id`;
await sql.end();

const q = await import('../src/lib/bibliotecas-queries');
const pq = await import('../src/lib/prescricao-queries');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const userOutro = { id: personalA2, role: 'personal' as const, academiaId: acadA.id };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };
const userAluno2 = { id: alunoA2, role: 'aluno' as const, academiaId: acadA.id };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id };

// Modelo de treino + aplicar (clone independente)
const modeloTreino: any = await q.criarBiblioteca(userPersonal, 'modelo',
  { modeloTipo: 'TREINO', titulo: 'Hipertrofia A', objetivo: 'Massa' });
await q.criarBiblioteca(userPersonal, 'modelo_exercicio',
  { modeloId: modeloTreino.id, exercicioId: ex1.id, series: 4, repeticoes: '10-12', carga: 40, ordem: 1 });
await q.criarBiblioteca(userPersonal, 'modelo_exercicio',
  { modeloId: modeloTreino.id, exercicioId: ex2.id, series: 3, repeticoes: '12', ordem: 2 });
const aplicadoTreino = await q.aplicarModelo(userPersonal, modeloTreino.id, clienteId);
check('modelo de treino aplicado gera treino com 2 itens',
  Boolean(aplicadoTreino?.registroId) && aplicadoTreino!.itens === 2);

// Modelo de dieta + aplicar
const frango: any = await pq.criarRegistro(userPersonal, clienteId, 'alimento',
  { nome: 'Frango grelhado', porcao: '100 g', kcal: 165, proteinaG: 31, carboG: 0, gorduraG: 3.6 });
const modeloDieta: any = await q.criarBiblioteca(userPersonal, 'modelo',
  { modeloTipo: 'DIETA', titulo: 'Definição 1800', kcalMeta: 1800 });
const almocoModelo: any = await q.criarBiblioteca(userPersonal, 'modelo_refeicao',
  { modeloId: modeloDieta.id, nome: 'Almoço', horario: '12:30', ordem: 1 });
await q.criarBiblioteca(userPersonal, 'modelo_refeicao_alimento',
  { refeicaoId: almocoModelo.id, alimentoId: frango.id, quantidade: 1.5 });
const aplicadoDieta = await q.aplicarModelo(userPersonal, modeloDieta.id, clienteId);
check('modelo de dieta aplicado gera plano com item',
  Boolean(aplicadoDieta?.registroId) && aplicadoDieta!.itens === 1);
const prescricao = await pq.getPrescricao(userPersonal, clienteId);
check('plano clonado aparece na prescrição com macros',
  prescricao!.planosAlimentares.length === 1
  && prescricao!.planosAlimentares[0].macros.kcal === 247.5);

// Modelo de cardio + aplicar
const modeloCardio: any = await q.criarBiblioteca(userPersonal, 'modelo',
  { modeloTipo: 'CARDIO', titulo: 'Cardio base', modalidade: 'Esteira', frequenciaSemana: 3, duracaoMin: 30, intensidade: 'Zona 2' });
const aplicadoCardio = await q.aplicarModelo(userPersonal, modeloCardio.id, clienteId);
check('modelo de cardio aplicado gera plano de cardio', Boolean(aplicadoCardio?.registroId));

// Clone independente: excluir modelo não apaga o aplicado
check('excluir modelo de treino', await q.excluirBiblioteca(userPersonal, 'modelo', modeloTreino.id));
const bibAposExcluir = await q.getBiblioteca(userPersonal);
check('modelo excluído some, demais ficam', bibAposExcluir.modelos.length === 2);

// Técnica, curso publicado x rascunho, aula oculta
await q.criarBiblioteca(userPersonal, 'tecnica',
  { nome: 'Drop set', descricao: 'Reduz a carga sem descanso', videoUrl: 'https://exemplo.com/drop.mp4', grupoMuscular: 'peito' });
const curso: any = await q.criarBiblioteca(userPersonal, 'curso',
  { titulo: 'Nutrição básica', publicado: true });
await q.criarBiblioteca(userPersonal, 'aula',
  { cursoId: curso.id, titulo: 'Aula 1', url: 'https://exemplo.com/aula1', duracaoMin: 12 });
await q.criarBiblioteca(userPersonal, 'aula',
  { cursoId: curso.id, titulo: 'Aula oculta', url: 'https://exemplo.com/oculta', publicado: false });
await q.criarBiblioteca(userPersonal, 'curso', { titulo: 'Curso rascunho' });

// Grupo + desafio + participantes + progresso
const grupo: any = await q.criarBiblioteca(userPersonal, 'grupo', { nome: 'Turma das 6h' });
await q.criarBiblioteca(userPersonal, 'grupo_membro', { grupoId: grupo.id, clienteId });
const desafio: any = await q.criarBiblioteca(userPersonal, 'desafio',
  { titulo: '21 dias de cardio', grupoId: grupo.id, inicio: '2026-12-01', fim: '2026-12-31', metaValor: 21, unidade: 'sessões' });
const participante: any = await q.criarBiblioteca(userPersonal, 'desafio_participante',
  { desafioId: desafio.id, clienteId, progresso: 7 });

// Visão do aluno: só publicado/dele, sem modelos
const bibAluno = await q.getBiblioteca(userAluno);
check('aluno não vê modelos', bibAluno.modelos.length === 0);
check('aluno vê só curso publicado com aula publicada',
  bibAluno.cursos.length === 1 && bibAluno.cursos[0].aulas.length === 1);
check('aluno vê técnica, grupo e desafio dele',
  bibAluno.tecnicas.length === 1 && bibAluno.grupos.length === 1 && bibAluno.desafios.length === 1);
check('progresso do aluno com percentual',
  bibAluno.desafios[0].participantes[0].pct === 33);
const bibAluno2 = await q.getBiblioteca(userAluno2);
check('outro aluno não vê grupo/desafio alheio',
  bibAluno2.grupos.length === 0 && bibAluno2.desafios.length === 0);

// Permissões: aluno não cria; outro tenant não vê/aplica/exclui;
// personal de outro cliente não aplica nesse cliente
let alunoCriou = false;
try { await q.criarBiblioteca(userAluno, 'tecnica', { nome: 'X' }); } catch { alunoCriou = true; }
check('aluno não cria na biblioteca', alunoCriou);
const bibB = await q.getBiblioteca(userB);
check('outro tenant vê biblioteca vazia',
  bibB.modelos.length === 0 && bibB.tecnicas.length === 0 && bibB.cursos.length === 0);
check('outro tenant não aplica modelo',
  (await q.aplicarModelo(userB, modeloDieta.id, clienteId)) === null);
check('personal de outro cliente não aplica modelo nele',
  (await q.aplicarModelo(userOutro, modeloDieta.id, clienteId)) === null);
check('outro tenant não exclui técnica',
  !(await q.excluirBiblioteca(userB, 'tecnica', bibAluno.tecnicas[0].id)));

// Progresso: aluno atualiza o próprio, não o de outro
const atualizado: any = await q.atualizarProgresso(userAluno, participante.id, 14);
check('aluno atualiza próprio progresso', atualizado?.progresso === '14.00');
check('outro aluno não atualiza progresso alheio',
  (await q.atualizarProgresso(userAluno2, participante.id, 21)) === null);
const bibFinal = await q.getBiblioteca(userAdmin);
check('admin vê biblioteca completa do tenant',
  bibFinal.modelos.length === 2 && bibFinal.cursos.length === 2
  && bibFinal.grupos.length === 1 && bibFinal.desafios.length === 1
  && bibFinal.desafios[0].participantes[0].pct === 67);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
