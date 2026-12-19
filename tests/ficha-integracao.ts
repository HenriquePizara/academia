// Integração Fase A (ficha única) em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@localhost:PORTA/banco npx tsx tests/ficha-integracao.ts
// Aplica todas as migrations num banco vazio e exercita getFicha/
// getFichaAluno/resolverClientePorAluno. NUNCA apontar para produção.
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
for (const arquivo of arquivos) {
  for (const stmt of readFileSync(`drizzle/${arquivo}`, 'utf8').split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migrations aplicadas (sem migration nova na Fase A)', arquivos.length >= 13);

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','ficha-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','ficha-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string, personalId: string | null = null) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role, personal_id)
    values (${academiaId}, ${email}, ${nome}, ${role}, ${personalId}) returning id`;
  return row.id as string;
}
const adminA = await usuario(acadA.id, 'admin@a.com', 'Admin A', 'admin');
const personalA = await usuario(acadA.id, 'personal@a.com', 'Personal A', 'personal');
const personalB = await usuario(acadA.id, 'personalb@a.com', 'Personal B', 'personal');
const personalTenantB = await usuario(acadB.id, 'personal@b.com', 'Personal Tenant B', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno', personalA);
const alunoB = await usuario(acadA.id, 'alunob@a.com', 'João Souza', 'aluno', personalB);
const alunoSemCrm = await usuario(acadA.id, 'semcrm@a.com', 'Sem CRM', 'aluno', personalA);

// Cliente completo: login alunoA (personal A nas duas metades)
const [cli] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, altura_cm, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', 165, 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = cli.id as string;
// Cliente sem login (pré-cadastro do personal A)
const [cliSemLogin] = await sql`
  insert into clientes (academia_id, personal_id, nome, etapa)
  values (${acadA.id}, ${personalA}, 'Pré Cadastro', 'PRE_CADASTRO') returning id`;
// Cliente restritivo: CRM do personal A, mas login é aluno do personal B
const [cliRestrito] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, etapa)
  values (${acadA.id}, ${alunoB}, ${personalA}, 'João Souza', 'EM_ACOMPANHAMENTO') returning id`;

await sql`insert into anamneses (academia_id, aluno_id, respostas)
  values (${acadA.id}, ${alunoA}, ${sql.json({ objetivo: 'Hipertrofia', nivelTreino: 'Intermediário' })})`;
const [ex] = await sql`insert into exercicios (academia_id, nome, grupo_muscular, owner_id)
  values (${acadA.id}, 'Supino reto', 'peito', ${personalA}) returning id`;
const [treinoVelho] = await sql`insert into treinos (academia_id, nome, personal_id, aluno_id, created_at)
  values (${acadA.id}, 'Treino antigo', ${personalA}, ${alunoA}, now() - interval '30 days') returning id`;
const [treino] = await sql`insert into treinos (academia_id, nome, personal_id, aluno_id)
  values (${acadA.id}, 'Treino A — peito', ${personalA}, ${alunoA}) returning id`;
await sql`insert into treino_exercicios (treino_id, exercicio_id, series, repeticoes, ordem)
  values (${treino.id}, ${ex.id}, 4, '10', 1)`;
await sql`insert into execucoes (academia_id, treino_id, aluno_id, data_execucao, concluido)
  values (${acadA.id}, ${treino.id}, ${alunoA}, current_date, true),
         (${acadA.id}, ${treinoVelho.id}, ${alunoA}, current_date - 20, true)`;
await sql`insert into treinos (academia_id, nome, personal_id, aluno_id)
  values (${acadA.id}, 'Treino sem CRM', ${personalA}, ${alunoSemCrm})`;

const [plano] = await sql`insert into planos_alimentares (academia_id, cliente_id, titulo, kcal_meta, ativo)
  values (${acadA.id}, ${clienteId}, 'Definição', 1800, true) returning id`;
await sql`insert into planos_alimentares (academia_id, cliente_id, titulo, ativo, created_at)
  values (${acadA.id}, ${clienteId}, 'Plano velho inativo', false, now() + interval '1 day')`;
const [alim] = await sql`insert into alimentos (academia_id, nome, kcal, proteina_g, carbo_g, gordura_g)
  values (${acadA.id}, 'Frango grelhado', 165, 31, 0, 3.6) returning id`;
const [ref] = await sql`insert into refeicoes (academia_id, plano_id, nome, horario, ordem)
  values (${acadA.id}, ${plano.id}, 'Almoço', '12:30', 1) returning id`;
await sql`insert into refeicao_alimentos (academia_id, refeicao_id, alimento_id, quantidade)
  values (${acadA.id}, ${ref.id}, ${alim.id}, 1.5)`;
await sql`insert into planos_cardio (academia_id, cliente_id, titulo, modalidade, frequencia_semana, duracao_min, ativo)
  values (${acadA.id}, ${clienteId}, 'Cardio leve', 'Esteira', 3, 30, true)`;
await sql`insert into avaliacoes_fisicas (academia_id, cliente_id, data, peso_kg)
  values (${acadA.id}, ${clienteId}, current_date - 30, 70),
         (${acadA.id}, ${clienteId}, current_date - 2, 68.5)`;
await sql`insert into cliente_arquivos (academia_id, cliente_id, tipo, titulo, url, data)
  values (${acadA.id}, ${clienteId}, 'FOTO', 'Frente', 'https://exemplo.com/frente.jpg', current_date - 2),
         (${acadA.id}, ${clienteId}, 'EXAME', 'Hemograma', 'https://exemplo.com/exame.pdf', current_date - 5)`;
await sql`insert into feedbacks (academia_id, cliente_id, autor_tipo, texto)
  values (${acadA.id}, ${clienteId}, 'treinador', 'Ótima evolução!')`;
await sql`insert into diario_registros (academia_id, cliente_id, data, humor, texto)
  values (${acadA.id}, ${clienteId}, current_date - 1, 4, 'Treinei bem')`;
await sql`insert into notas_cliente (academia_id, cliente_id, titulo, texto, fixada)
  values (${acadA.id}, ${clienteId}, 'Atenção', 'Joelho sensível — nota interna', true)`;
await sql`insert into cliente_entregas (academia_id, cliente_id, tipo, concluida, concluida_em)
  values (${acadA.id}, ${clienteId}, 'ANAMNESE', true, now() - interval '10 days'),
         (${acadA.id}, ${clienteId}, 'TREINO', false, null)`;
await sql`insert into transacoes_financeiras
    (academia_id, cliente_id, tipo, categoria, descricao, valor_centavos, origem, status, vencimento)
  values (${acadA.id}, ${clienteId}, 'RECEITA', 'Mensalidade', 'Mensalidade dezembro', 14990, 'MENSALIDADE', 'PENDENTE', current_date - 5),
         (${acadA.id}, ${clienteId}, 'RECEITA', 'Mensalidade', 'Mensalidade novembro', 14990, 'MENSALIDADE', 'PAGO', current_date - 35)`;
const [produto] = await sql`insert into produtos (academia_id, nome, tipo, status)
  values (${acadA.id}, 'Plano mensal', 'PLANO', 'ATIVO') returning id`;
await sql`insert into pedidos (academia_id, produto_id, aluno_id, comprador_nome, comprador_email, status, valor_bruto_centavos, valor_centavos, referencia_externa)
  values (${acadA.id}, ${produto.id}, ${alunoA}, 'Maria Silva', 'maria@exemplo.com', 'PAGO', 14990, 14990, 'ficha-ref-1')`;
const [grupo] = await sql`insert into grupos (academia_id, nome) values (${acadA.id}, 'Turma manhã') returning id`;
await sql`insert into grupo_membros (academia_id, grupo_id, cliente_id) values (${acadA.id}, ${grupo.id}, ${clienteId})`;
const [desafio] = await sql`insert into desafios (academia_id, titulo, ativo) values (${acadA.id}, 'Desafio 21 dias', true) returning id`;
await sql`insert into desafio_participantes (academia_id, desafio_id, cliente_id, progresso)
  values (${acadA.id}, ${desafio.id}, ${clienteId}, 7)`;
const [pesquisa] = await sql`insert into nps_pesquisas (academia_id, titulo) values (${acadA.id}, 'NPS dezembro') returning id`;
await sql`insert into nps_respostas (academia_id, pesquisa_id, cliente_id, user_id, nota, comentario)
  values (${acadA.id}, ${pesquisa.id}, ${clienteId}, ${alunoA}, 9, 'Adorando')`;
const [evento] = await sql`insert into agenda_eventos (academia_id, titulo, data)
  values (${acadA.id}, 'Avaliação mensal', current_date + 7) returning id`;
await sql`insert into agenda_participantes (academia_id, evento_id, cliente_id, status)
  values (${acadA.id}, ${evento.id}, ${clienteId}, 'CONFIRMADO')`;
await sql.end();

const q = await import('../src/lib/ficha-queries');
const uAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id };
const uPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const uOutro = { id: personalB, role: 'personal' as const, academiaId: acadA.id };
const uTenantB = { id: personalTenantB, role: 'personal' as const, academiaId: acadB.id };
const uAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id };
const uAlunoSemCrm = { id: alunoSemCrm, role: 'aluno' as const, academiaId: acadA.id };

// Ficha completa do treinador
const ficha: any = await q.getFicha(uPersonal, clienteId);
check('ficha completa carrega', Boolean(ficha));
check('anamnese do login vinculado', ficha?.anamnese?.respostas?.objetivo === 'Hipertrofia');
check('treino vigente é o mais recente com exercícios',
  ficha?.treinoVigente?.nome === 'Treino A — peito'
  && ficha.treinoVigente.exercicios.length === 1
  && ficha.treinoVigente.exercicios[0].nome === 'Supino reto');
check('frequência conta sessões concluídas', ficha?.frequencia?.totalConcluidas === 2);
check('dieta vigente é a ativa (não a inativa mais nova)',
  ficha?.dietaVigente?.titulo === 'Definição' && ficha.dietaVigente.refeicoes.length === 1);
check('cardio ativo', ficha?.cardioVigente?.modalidade === 'Esteira');
check('avaliações com IMC, recente primeiro',
  ficha?.prescricao?.avaliacoes?.length === 2 && ficha.prescricao.avaliacoes[0].imc !== null);
check('arquivos foto+exame', ficha?.prescricao?.arquivos?.length === 2);
check('financeiro do cliente com inadimplência',
  ficha?.financeiro?.transacoes?.length === 2 && ficha.financeiro.vencidas === 1
  && ficha.financeiro.pedidos.length === 1);
check('notas internas na visão do treinador', ficha?.notas?.length === 1);
check('grupos/desafios/NPS/agenda', ficha?.grupos?.length === 1
  && ficha.desafios.length === 1 && ficha.nps.length === 1 && ficha.agenda.length === 1);
const datas = (ficha?.timeline ?? []).map((e: any) => e.data);
check('timeline ordenada desc e derivada',
  datas.length >= 10 && datas.every((d: string, i: number) => i === 0 || datas[i - 1] >= d));
check('alerta de inadimplência presente',
  ficha?.alertas?.some((a: any) => a.codigo === 'inadimplencia'));
check('admin vê a ficha', Boolean(await q.getFicha(uAdmin, clienteId)));

// Isolamento e regra mais restritiva
check('outro tenant barrado', (await q.getFicha(uTenantB, clienteId)) === null);
check('personal de outro aluno barrado', (await q.getFicha(uOutro, clienteId)) === null);
check('cliente dele mas aluno de outro personal: barrado (restritiva)',
  (await q.getFicha(uPersonal, cliRestrito.id)) === null);
check('admin vê mesmo o restritivo', Boolean(await q.getFicha(uAdmin, cliRestrito.id)));
check('aluno não usa getFicha do treinador', (await q.getFicha(uAluno, clienteId)) === null);

// Sem login vinculado: estado vazio, sem quebrar
const semLogin: any = await q.getFicha(uPersonal, cliSemLogin.id);
check('cliente sem login: ficha com estados vazios',
  Boolean(semLogin) && semLogin.login === null && semLogin.anamnese === null
  && semLogin.treinoVigente === null
  && semLogin.alertas.some((a: any) => a.codigo === 'sem_login'));

// Permissão financeiro revogada: some seção e timeline financeira
const sql2 = postgres(url, { max: 1 });
await sql2`insert into usuario_permissoes (academia_id, user_id, permissao, concedido)
  values (${acadA.id}, ${personalA}, 'financeiro', false)`;
const semFin: any = await q.getFicha(uPersonal, clienteId);
check('sem permissão financeiro: seção e timeline sem valores',
  semFin?.podeFinanceiro === false && semFin.financeiro === null
  && !semFin.timeline.some((e: any) => e.tipo === 'financeiro' || e.tipo === 'pedido'));
await sql2`delete from usuario_permissoes where user_id = ${personalA}`;
await sql2.end();

// Visão do aluno: só a própria, sem notas
const doAluno: any = await q.getFichaAluno(uAluno);
check('aluno vê a própria ficha', Boolean(doAluno) && doAluno.cliente?.id === clienteId);
check('notas internas não vazam ao aluno',
  doAluno?.notas?.length === 0
  && !JSON.stringify(doAluno).includes('nota interna'));
check('aluno vê financeiro só dele', doAluno?.financeiro?.transacoes?.length === 2);
check('personal não usa getFichaAluno', (await q.getFichaAluno(uPersonal)) === null);

// Aluno sem CRM: metade do login
const semCrm: any = await q.getFichaAluno(uAlunoSemCrm);
check('aluno sem CRM: treino do login, cliente null',
  Boolean(semCrm) && semCrm.semCadastroCrm === true && semCrm.cliente === null
  && semCrm.treinoVigente?.nome === 'Treino sem CRM' && semCrm.notas.length === 0);

// Resolução aluno -> ficha (redirect da rota antiga)
check('resolverClientePorAluno acha o vínculo',
  (await q.resolverClientePorAluno(uPersonal, alunoA)) === clienteId);
check('resolverClientePorAluno sem vínculo = null',
  (await q.resolverClientePorAluno(uPersonal, alunoSemCrm)) === null);
check('resolverClientePorAluno outro tenant = null',
  (await q.resolverClientePorAluno(uTenantB, alunoA)) === null);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
