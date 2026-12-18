// Integração Fase 3 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco_descartavel npx tsx tests/prescricao-integracao.ts
// Aplica as migrations 0000-0006 num banco vazio e exercita a prescrição.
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
check('migration 0006 aplicada', arquivos.some((f) => f.startsWith('0006')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('alimentos','planos_alimentares','refeicoes','refeicao_alimentos',
    'planos_cardio','avaliacoes_fisicas','cliente_arquivos','feedbacks',
    'diario_registros','notas_cliente')`;
check('10 tabelas de prescrição criadas', tabelas.length === 10);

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
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, altura_cm, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', 165, 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = clienteRow.id as string;
await sql.end();

const q = await import('../src/lib/prescricao-queries');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const userOutro = { id: personalA2, role: 'personal' as const, academiaId: acadA.id };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id };

// Dieta completa: alimento -> plano -> refeição -> item, macros somados
const frango: any = await q.criarRegistro(userPersonal, clienteId, 'alimento',
  { nome: 'Frango grelhado', porcao: '100 g', kcal: 165, proteinaG: 31, carboG: 0, gorduraG: 3.6 });
const arroz: any = await q.criarRegistro(userPersonal, clienteId, 'alimento',
  { nome: 'Arroz branco', porcao: '100 g', kcal: 130, proteinaG: 2.7, carboG: 28, gorduraG: 0.3 });
check('alimentos criados no tenant', Boolean(frango?.id && arroz?.id));
const plano: any = await q.criarRegistro(userPersonal, clienteId, 'plano_alimentar',
  { titulo: 'Definição', objetivo: 'Perder gordura', kcalMeta: 1800 });
const almoco: any = await q.criarRegistro(userPersonal, clienteId, 'refeicao',
  { planoId: plano.id, nome: 'Almoço', horario: '12:30', ordem: 2 });
await q.criarRegistro(userPersonal, clienteId, 'refeicao_alimento',
  { refeicaoId: almoco.id, alimentoId: frango.id, quantidade: 1.5 });
await q.criarRegistro(userPersonal, clienteId, 'refeicao_alimento',
  { refeicaoId: almoco.id, alimentoId: arroz.id, quantidade: 2 });

const dados = await q.getPrescricao(userPersonal, clienteId);
const planoLido = dados!.planosAlimentares[0];
check('plano com refeição e 2 itens',
  planoLido.refeicoes.length === 1 && planoLido.refeicoes[0].itens.length === 2);
check('macros do plano somados (247,5 + 260 = 507,5 kcal)',
  planoLido.macros.kcal === 507.5 && planoLido.macros.proteinaG === 51.9);

// Cardio, avaliação (com IMC), arquivo, feedback, nota
await q.criarRegistro(userPersonal, clienteId, 'plano_cardio',
  { titulo: 'Cardio leve', modalidade: 'Esteira', frequenciaSemana: 3, duracaoMin: 30, intensidade: 'Zona 2' });
await q.criarRegistro(userPersonal, clienteId, 'avaliacao',
  { data: '2026-12-01', pesoKg: 70, gorduraPct: 25 });
await q.criarRegistro(userPersonal, clienteId, 'avaliacao',
  { data: '2026-12-18', pesoKg: 68.5, gorduraPct: 23.5, cinturaCm: 78 });
await q.criarRegistro(userPersonal, clienteId, 'arquivo',
  { tipoArquivo: 'FOTO', titulo: 'Frente dezembro', url: 'https://exemplo.com/frente.jpg' });
await q.criarRegistro(userPersonal, clienteId, 'arquivo',
  { tipoArquivo: 'EXAME', titulo: 'Hemograma', url: 'https://exemplo.com/exame.pdf' });
await q.criarRegistro(userPersonal, clienteId, 'feedback', { texto: 'Ótima evolução!' });
await q.criarRegistro(userPersonal, clienteId, 'nota', { titulo: 'Atenção', texto: 'Joelho sensível', fixada: true });

const completo = await q.getPrescricao(userAdmin, clienteId);
check('admin vê cardio/arquivos/feedback/nota',
  completo!.planosCardio.length === 1 && completo!.arquivos.length === 2
  && completo!.feedbacks.length === 1 && completo!.notas.length === 1);
check('avaliação mais recente primeiro com IMC',
  completo!.avaliacoes[0].pesoKg === '68.50' && completo!.avaliacoes[0].imc === 25.2);

// Isolamento: outro tenant e outro personal não veem nem criam
check('outro tenant não vê prescrição', (await q.getPrescricao(userB, clienteId)) === null);
check('personal de outro cliente não vê', (await q.getPrescricao(userOutro, clienteId)) === null);
check('outro tenant não cria registro',
  (await q.criarRegistro(userB, clienteId, 'nota', { texto: 'invasão' })) === null);

// Aluno: lê a própria (sem notas), registra feedback e diário, não prescreve
const doAluno = await q.getPrescricao(userAluno, clienteId);
check('aluno lê a própria prescrição sem notas internas',
  Boolean(doAluno) && doAluno!.notas.length === 0 && doAluno!.planosAlimentares.length === 1);
await q.criarRegistro(userAluno, clienteId, 'feedback', { texto: 'Semana boa', nota: 5 });
await q.criarRegistro(userAluno, clienteId, 'diario',
  { data: '2026-12-18', humor: 4, sonoHoras: 7.5, aguaMl: 2000, texto: 'Treinei bem' });
const diarioAtualizado: any = await q.criarRegistro(userAluno, clienteId, 'diario',
  { data: '2026-12-18', humor: 5, aguaMl: 2500 });
check('diário do mesmo dia atualiza (upsert)', diarioAtualizado.humor === 5);
let alunoPrescreveu = false;
try {
  await q.criarRegistro(userAluno, clienteId, 'plano_cardio', { titulo: 'X', modalidade: 'Y' });
} catch { alunoPrescreveu = true; }
check('aluno não cria prescrição', alunoPrescreveu);
let urlRuim = false;
try {
  await q.criarRegistro(userPersonal, clienteId, 'arquivo',
    { tipoArquivo: 'FOTO', titulo: 'X', url: 'javascript:alert(1)' });
} catch { urlRuim = true; }
check('URL não-http recusada', urlRuim);

// Exclusão respeita dono/tenant
const notaId = completo!.notas[0].id;
check('outro tenant não exclui nota', !(await q.excluirRegistro(userB, clienteId, 'nota', notaId)));
check('personal exclui nota', await q.excluirRegistro(userPersonal, clienteId, 'nota', notaId));
check('nota excluída some', (await q.getPrescricao(userAdmin, clienteId))!.notas.length === 0);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
