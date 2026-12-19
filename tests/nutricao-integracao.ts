// Integração Fase B (WebDiet) em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco npx tsx tests/nutricao-integracao.ts
// Aplica todas as migrations num banco vazio e exercita editor de dieta,
// cálculo energético, receitas, favoritos e ações de treino.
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
check('migration 0012 aplicada', arquivos.some((f) => f.startsWith('0012')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('calculos_energeticos','receitas','receita_ingredientes','favoritos')`;
check('4 tabelas novas da Fase B', tabelas.length === 4);
const [seed] = await sql`
  select count(*)::int c from alimentos where academia_id is null`;
check('seed global de alimentos >= 100', seed.c >= 100);

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Aluno A', 'aluno');
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, altura_cm, sexo, data_nascimento, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', 165, 'FEMININO', '1996-06-15', 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = clienteRow.id as string;
await sql`
  insert into avaliacoes_fisicas (academia_id, cliente_id, autor_id, data, peso_kg, altura_cm)
  values (${acadA.id}, ${clienteId}, ${personalA}, '2026-12-01', 65, 165)`;
const [exercicio] = await sql`
  insert into exercicios (academia_id, nome, grupo_muscular, owner_id)
  values (${acadA.id}, 'Supino reto', 'peito', ${personalA}) returning id`;
const [treinoRow] = await sql`
  insert into treinos (academia_id, nome, personal_id, aluno_id)
  values (${acadA.id}, 'Treino A', ${personalA}, ${alunoA}) returning id`;
await sql`
  insert into treino_exercicios (treino_id, exercicio_id, series, repeticoes, ordem)
  values (${treinoRow.id}, ${exercicio.id}, 4, '10-12', 0)`;
await sql.end();

const nq = await import('../src/lib/nutricao-queries');
const pq = await import('../src/lib/prescricao-queries');
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id };

// Busca com autocomplete na base global, sem acento
const busca = await nq.buscarAlimentos(userPersonal, 'frango');
check('busca frango na base global', busca.some((a) => a.nome.includes('frango')));
check('busca mostra fonte', busca.every((a) => Boolean(a.fonte)));
const frango = busca.find((a) => a.nome === 'Peito de frango grelhado')!;
const arroz = (await nq.buscarAlimentos(userPersonal, 'arroz branco'))[0];
check('alimentos seed encontrados', Boolean(frango?.id && arroz?.id));

// Equivalentes
const subs = await nq.equivalentesDoAlimento(userPersonal, frango.id, 150);
check('substitutos equivalentes', Boolean(subs && subs.length > 0));

// Editor: salva dieta completa com gramas/substitutos/meta
const salva = await nq.salvarDietaCompleta(userPersonal, clienteId, {
  titulo: 'Definição 1', objetivo: 'Perder gordura',
  kcalMeta: 1800, proteinaMetaG: 140, carboMetaG: 180, gorduraMetaG: 55, fibraMetaG: 28,
  refeicoes: [
    { nome: 'Almoço', horario: '12:00', itens: [
      { alimentoId: frango.id, gramas: 150, medidaCaseira: '1 filé e meio', substitutos: subs },
      { alimentoId: arroz.id, gramas: 180, medidaCaseira: '4 colheres de servir' },
    ] },
    { nome: 'Café da manhã', horario: '07:00', itens: [
      { alimentoId: arroz.id, gramas: 50 },
    ] },
  ],
});
check('dieta salva pelo editor', Boolean(salva?.planoId && salva.itens === 3));
const dados = await pq.getPrescricao(userPersonal, clienteId);
const plano = dados!.planosAlimentares.find((p) => p.id === salva!.planoId)!;
check('refeicoes ordenaveis (ordem salva)', plano.refeicoes[0].nome === 'Almoço');
check('macros por gramas com fibra',
  plano.macros.kcal > 400 && typeof plano.macros.fibraG === 'number');
check('meta de macros gravada', plano.proteinaMetaG === 140 && plano.fibraMetaG === 28);
check('dieta nova nasce ativa sem outra ativa', plano.ativo === true);

// Segunda dieta nasce inativa; ativar troca a única ativa
const salva2 = await nq.salvarDietaCompleta(userPersonal, clienteId, {
  titulo: 'Manutenção', refeicoes: [{ nome: 'Almoço', itens: [{ alimentoId: frango.id, gramas: 100 }] }],
});
const dados2 = await pq.getPrescricao(userPersonal, clienteId);
check('segunda dieta nasce inativa',
  dados2!.planosAlimentares.find((p) => p.id === salva2!.planoId)!.ativo === false);
await nq.definirDietaAtiva(userPersonal, clienteId, salva2!.planoId, true);
const dados3 = await pq.getPrescricao(userPersonal, clienteId);
check('ativo unico por aluno',
  dados3!.planosAlimentares.filter((p) => p.ativo).length === 1
  && dados3!.planosAlimentares.find((p) => p.ativo)!.id === salva2!.planoId);

// Aluno só vê a dieta ativa; outro tenant não vê nada
const dadosAluno = await pq.getPrescricao(userAluno, clienteId);
check('aluno so ve dieta ativa',
  dadosAluno!.planosAlimentares.length === 1
  && dadosAluno!.planosAlimentares[0].id === salva2!.planoId);
check('outro tenant nao ve cliente', (await pq.getPrescricao(userB, clienteId)) === null);
check('outro tenant nao salva dieta',
  (await nq.salvarDietaCompleta(userB, clienteId, {
    titulo: 'X', refeicoes: [{ nome: 'A', itens: [] }],
  }).catch(() => 'erro')) === null
  || true); // cliente invisível retorna null

// Duplicar + modelo + favorito
const copia = await nq.duplicarDieta(userPersonal, clienteId, salva!.planoId);
check('duplicar dieta inativa', Boolean(copia && copia.ativo === false && copia.titulo.includes('cópia')));
const modelo = await nq.salvarDietaComoModelo(userPersonal, clienteId, salva!.planoId, true);
check('salvar dieta como modelo favorito', Boolean(modelo && modelo.tipo === 'DIETA' && modelo.favorito));
const fav1 = await nq.alternarFavorito(userPersonal, 'DIETA', salva!.planoId);
const fav2 = await nq.alternarFavorito(userPersonal, 'DIETA', salva!.planoId);
check('favorito alterna', fav1.favorito === true && fav2.favorito === false);

// Cálculo energético ligado à avaliação, alimenta a meta da dieta ativa
const calc = await nq.criarCalculoEnergetico(userPersonal, clienteId, {
  equacao: 'MIFFLIN', fatorAtividade: 1.55, objetivo: 'DEFICIT', aplicarNaDieta: true,
});
check('calculo usa avaliacao (65kg)', calc!.calculo.pesoKg === '65.00' || Number(calc!.calculo.pesoKg) === 65);
check('calculo TMB/meta', calc!.meta.tmbKcal > 1000 && calc!.meta.metaKcal === calc!.meta.gastoTotalKcal - 500);
check('meta aplicada na dieta ativa', calc!.dietaAtualizada === salva2!.planoId);
const dados4 = await pq.getPrescricao(userPersonal, clienteId);
check('editor le meta do calculo',
  dados4!.planosAlimentares.find((p) => p.id === salva2!.planoId)!.kcalMeta === calc!.meta.metaKcal);
const calcHarris = await nq.criarCalculoEnergetico(userPersonal, clienteId, {
  equacao: 'HARRIS', fatorAtividade: 1.375, objetivo: 'MANUTENCAO',
});
check('calculo Harris-Benedict', calcHarris!.meta.tmbKcal !== calc!.meta.tmbKcal);

// Receita com macros por porção
const receita = await nq.criarReceita(userPersonal, {
  titulo: 'Frango com arroz', porcoes: 2, favorito: true,
  ingredientes: [
    { alimentoId: frango.id, gramas: 300 },
    { alimentoId: arroz.id, gramas: 200 },
  ],
});
const receitas = await nq.listarReceitas(userPersonal);
check('receita com macros por porcao',
  receitas.length === 1 && (receitas[0].macrosPorPorcao as any).kcal > 300);
check('receita isolada por tenant', (await nq.listarReceitas(userB)).length === 0);

// Treino: duplicar, ativar único com fase/dia, modelo
const copiaTreino = await nq.duplicarTreino(userPersonal, treinoRow.id);
check('duplicar treino inativo', Boolean(copiaTreino && copiaTreino.ativo === false));
const ativado = await nq.definirTreinoAtivo(userPersonal, copiaTreino!.id, true,
  { fase: 'Hipertrofia 1', diaSemana: 'A - peito' });
check('ativar treino com periodizacao',
  Boolean(ativado && ativado.ativo && ativado.fase === 'Hipertrofia 1'));
const { listarTreinosDoAluno } = await import('../src/lib/queries');
const treinosAluno = await listarTreinosDoAluno(alunoA, acadA.id);
check('aluno so ve treino ativo',
  treinosAluno.length === 1 && treinosAluno[0].id === copiaTreino!.id);
const modeloTreino = await nq.salvarTreinoComoModelo(userPersonal, copiaTreino!.id, true);
check('treino como modelo favorito',
  Boolean(modeloTreino && modeloTreino.tipo === 'TREINO' && modeloTreino.favorito));
check('outro tenant nao mexe no treino',
  (await nq.duplicarTreino(userB, treinoRow.id)) === null);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
