// Integração Fase 7 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco npx tsx tests/plataforma-integracao.ts
// Aplica as migrations 0000-0010 num banco vazio e exercita a plataforma.
// NUNCA apontar para produção: o script recusa hosts que não sejam locais.
// Webhook: nenhum envio para rede interna; teste de envio usa domínio
// inexistente (falha registrada) e SSRF é recusado antes do fetch.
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
async function esperaErro(nome: string, fn: () => Promise<any>, trecho?: string) {
  try {
    await fn();
    check(nome, false);
  } catch (e: any) {
    check(nome, !trecho || String(e?.message ?? '').includes(trecho));
  }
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
check('migration 0010 aplicada', arquivos.some((f) => f.startsWith('0010')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('usuario_permissoes','academia_configuracoes',
    'configuracao_modelos','chaves_api','webhooks','webhook_entregas',
    'nps_pesquisas','nps_respostas')`;
check('8 tabelas de plataforma criadas', tabelas.length === 8);

const [acadA] = await sql`insert into academias (nome, slug) values ('Academia A','acad-a') returning id`;
const [acadB] = await sql`insert into academias (nome, slug) values ('Academia B','acad-b') returning id`;
async function usuario(academiaId: string, email: string, nome: string, role: string) {
  const [row] = await sql`
    insert into users (academia_id, email, nome, role)
    values (${academiaId}, ${email}, ${nome}, ${role}) returning id`;
  return row.id as string;
}
const adminA = await usuario(acadA.id, 'admin@a.com', 'Admin A', 'admin');
const personalA = await usuario(acadA.id, 'personal@a.com', 'Carlos Personal', 'personal');
const personalA2 = await usuario(acadA.id, 'personal2@a.com', 'Personal A2', 'personal');
const alunoA = await usuario(acadA.id, 'aluno@a.com', 'Maria Silva', 'aluno');
const alunoA2 = await usuario(acadA.id, 'aluno2@a.com', 'João Souza', 'aluno');
const adminB = await usuario(acadB.id, 'admin@b.com', 'Admin B', 'admin');
const hoje = new Date().toISOString().slice(0, 10);
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa, data_nascimento)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com',
    'EM_ACOMPANHAMENTO', ${hoje.slice(0, 4) + hoje.slice(4)})
  returning id`;
const clienteId = clienteRow.id as string;
const [cliente2Row] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA2}, ${personalA2}, 'João Souza', 'joao@exemplo.com', 'PRE_CADASTRO')
  returning id`;
const cliente2Id = cliente2Row.id as string;
// Inadimplência + atividade antiga para relatórios/copiloto/churn.
await sql`
  insert into transacoes_financeiras (academia_id, cliente_id, tipo, categoria,
    descricao, valor_centavos, origem, status, vencimento)
  values (${acadA.id}, ${clienteId}, 'RECEITA', 'Mensalidade',
    'Mensalidade vencida', 14990, 'MENSALIDADE', 'PENDENTE', '2020-01-10')`;
const [treino] = await sql`
  insert into treinos (academia_id, nome, personal_id, aluno_id)
  values (${acadA.id}, 'Treino A', ${personalA}, ${alunoA}) returning id`;
await sql`
  insert into execucoes (academia_id, treino_id, aluno_id, data_execucao, concluido)
  values (${acadA.id}, ${treino.id}, ${alunoA}, '2020-01-15', true)`;
await sql.end();

const q = await import('../src/lib/plataforma-queries');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id, nome: 'Admin A' };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Carlos Personal' };
const userOutro = { id: personalA2, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A2' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id, nome: 'Maria Silva' };
const userAluno2 = { id: alunoA2, role: 'aluno' as const, academiaId: acadA.id, nome: 'João Souza' };
const userB = { id: adminB, role: 'admin' as const, academiaId: acadB.id, nome: 'Admin B' };

// Permissões: padrão compatível, concessão, revogação, só admin gerencia
check('personal nasce com financeiro e sem integrações',
  await q.temPermissao(userPersonal, 'financeiro')
  && !(await q.temPermissao(userPersonal, 'integracoes'))
  && !(await q.temPermissao(userPersonal, 'configuracoes')));
await esperaErro('personal não cria chave sem permissão de integrações',
  () => q.criarPlataforma(userPersonal, 'criar_chave_api', { nome: 'X' }), 'Sem permissão');
await esperaErro('personal não gerencia permissões',
  () => q.criarPlataforma(userPersonal, 'definir_permissao',
    { userId: personalA2, permissao: 'financeiro', concedido: false }), 'Só o admin');
await q.criarPlataforma(userAdmin, 'definir_permissao',
  { userId: personalA, permissao: 'integracoes', concedido: true });
check('admin concede integrações ao personal',
  await q.temPermissao(userPersonal, 'integracoes'));
await q.criarPlataforma(userAdmin, 'definir_permissao',
  { userId: personalA2, permissao: 'financeiro', concedido: false });
check('admin revoga financeiro do outro personal (padrão mantido p/ demais)',
  !(await q.temPermissao(userOutro, 'financeiro'))
  && await q.temPermissao(userOutro, 'biblioteca'));
await esperaErro('admin não é revogável',
  () => q.criarPlataforma(userAdmin, 'definir_permissao',
    { userId: adminA, permissao: 'financeiro', concedido: false }), 'não é revogável');
check('permissão de outro tenant não vaza',
  !(await q.temPermissao({ ...userPersonal, academiaId: acadB.id }, 'integracoes')));

// Configurações e modelos
await esperaErro('personal sem configurações não salva config',
  () => q.criarPlataforma(userOutro, 'salvar_config', { moeda: 'BRL' }), 'Sem permissão');
const cfg: any = await q.criarPlataforma(userAdmin, 'salvar_config', {
  nomeExibicao: 'Academia A Prime', corPrimaria: '#123abc', moeda: 'BRL',
  fusoHorario: 'America/Sao_Paulo', diasAlertaVencimento: 5,
  diasAlertaAniversario: 3, modulos: { loja: false },
});
check('config salva e validada', cfg.corPrimaria === '#123ABC' && cfg.modulos.loja === false);
const modelo: any = await q.criarPlataforma(userAdmin, 'salvar_modelo_config',
  { nome: 'Padrão A' });
await q.criarPlataforma(userAdmin, 'salvar_config', { nomeExibicao: 'Outra' });
const aplicada: any = await q.criarPlataforma(userAdmin, 'aplicar_modelo_config',
  { modeloId: modelo.id });
check('modelo de config aplica de volta', aplicada.nomeExibicao === 'Academia A Prime');
check('config do tenant B é o padrão (isolamento)',
  (await q.getConfig(userB)).nomeExibicao === null);

// Chaves de API: hash, autenticação, revogação, tenant
const chaveCriada: any = await q.criarPlataforma(userPersonal, 'criar_chave_api',
  { nome: 'Planilha externa' });
check('chave completa aparece uma vez na criação',
  chaveCriada.chave?.startsWith('wb_live_') && chaveCriada.prefixo);
const bundle: any = await q.getPlataforma(userAdmin);
check('bundle não expõe chave completa nem hash',
  !JSON.stringify(bundle.chavesApi).includes(chaveCriada.chave)
  && !('hash' in bundle.chavesApi[0]));
const sessao = await q.autenticarChaveApi(chaveCriada.chave);
check('chave autentica no tenant certo', sessao?.academiaId === acadA.id);
const resumo: any = await q.resumoIntegracao(sessao!.academiaId);
check('resumo de integração sem e-mail de cliente',
  resumo.clientes.total === 2 && !JSON.stringify(resumo).includes('maria@exemplo.com'));
check('chave inválida recusada', (await q.autenticarChaveApi('wb_live_errada')) === null);
await q.criarPlataforma(userAdmin, 'revogar_chave_api', { chaveId: chaveCriada.id });
check('chave revogada recusada', (await q.autenticarChaveApi(chaveCriada.chave)) === null);
check('chave do tenant A invisível no bundle do B',
  (await q.getPlataforma(userB)).chavesApi.length === 0);

// Webhooks: SSRF na criação, segredo uma vez, máscara, teste com falha
await esperaErro('webhook para localhost recusado na criação',
  () => q.criarPlataforma(userAdmin, 'criar_webhook',
    { nome: 'Interno', url: 'https://127.0.0.1/hook', eventos: ['teste'] }), 'privado');
await esperaErro('webhook http recusado na criação',
  () => q.criarPlataforma(userAdmin, 'criar_webhook',
    { nome: 'Http', url: 'http://exemplo.com/hook', eventos: ['teste'] }), 'https');
const webhook: any = await q.criarPlataforma(userAdmin, 'criar_webhook', {
  nome: 'CRM externo',
  url: 'https://dominio-inexistente-teste-12345.com/hook',
  eventos: ['teste', 'nps.resposta'],
});
check('segredo do webhook aparece uma vez na criação',
  webhook.segredo?.startsWith('whsec_'));
const bundle2: any = await q.getPlataforma(userAdmin);
const webhookListado = bundle2.webhooks.find((w: any) => w.id === webhook.id);
check('webhook listado só com máscara, sem segredo',
  webhookListado && !('segredo' in webhookListado)
  && webhookListado.segredoMascarado.includes('••••')
  && !JSON.stringify(bundle2.webhooks).includes(webhook.segredo));
const entrega: any = await q.criarPlataforma(userAdmin, 'testar_webhook',
  { webhookId: webhook.id });
check('teste para domínio inexistente registra FALHOU sem vazar segredo',
  entrega?.status === 'FALHOU' && entrega?.tentativas === 1
  && !JSON.stringify(entrega).includes(webhook.segredo));
// SSRF no envio: webhook gravado direto no banco apontando p/ interno.
const sql2 = postgres(url, { max: 1 });
const [interno] = await sql2`
  insert into webhooks (academia_id, nome, url, eventos, segredo)
  values (${acadA.id}, 'Interno forjado', 'https://169.254.169.254/latest',
    '["teste"]'::jsonb, 'whsec_forjado') returning id`;
await sql2.end();
await esperaErro('teste para IP interno recusado antes do envio (SSRF)',
  () => q.criarPlataforma(userAdmin, 'testar_webhook', { webhookId: interno.id }),
  'privado');
check('webhook do tenant A invisível no B',
  (await q.getPlataforma(userB)).webhooks.length === 0);

// NPS: criar, responder, atualizar, isolamento do aluno
const pesquisa: any = await q.criarPlataforma(userPersonal, 'criar_pesquisa_nps',
  { titulo: 'Pesquisa teste' });
check('pesquisa NPS criada ativa', pesquisa?.ativa === true);
const resposta: any = await q.responderNps(userAluno,
  { pesquisaId: pesquisa.id, nota: 10, comentario: 'Ótimo atendimento' });
check('aluno responde NPS dele', resposta?.nota === 10 && resposta?.clienteId === clienteId);
const atualizada: any = await q.responderNps(userAluno,
  { pesquisaId: pesquisa.id, nota: 4, comentario: 'Mudei de ideia' });
check('aluno atualiza a própria resposta sem duplicar',
  atualizada?.id === resposta?.id && atualizada?.nota === 4);
await q.responderNps(userAluno2, { pesquisaId: pesquisa.id, nota: 9 });
const npsAluno: any = await q.getNpsAluno(userAluno);
check('aluno só vê a própria resposta',
  npsAluno.pesquisas[0]?.minhaResposta?.nota === 4
  && !JSON.stringify(npsAluno).includes('João'));
await esperaErro('nota NPS inválida recusada',
  () => q.responderNps(userAluno, { pesquisaId: pesquisa.id, nota: 11 }), '0 a 10');
await esperaErro('treinador não responde NPS pelo aluno',
  () => q.responderNps(userPersonal as any, { pesquisaId: pesquisa.id, nota: 10 }),
  'Só o aluno');
const bundle3: any = await q.getPlataforma(userAdmin);
check('evento NPS registrou entrega pendente p/ assinante',
  bundle3.entregas.some((e: any) => e.evento === 'nps.resposta' && e.status === 'PENDENTE'));

// Relatórios, engajamento, churn, copiloto
const rel: any = await q.getRelatorios(userAdmin);
check('renovação lista vencida com total',
  rel.renovacao.vencidas.length === 1
  && rel.renovacao.totalVencidoCentavos === 14990);
const maria = rel.engajamento.find((e: any) => e.clienteId === clienteId);
check('engajamento/churn da cliente inativa e inadimplente',
  maria?.churn.faixa === 'alto' && maria?.inadimplente === true
  && maria?.execucoes30d === 0);
check('NPS geral calculado das respostas',
  rel.nps.geral.respostas === 2 && rel.nps.geral.promotores === 1
  && rel.nps.geral.detratores === 1 && rel.nps.geral.nps === 0);
check('copiloto determinístico com insights dos dados semeados',
  rel.copiloto.llmConfigurado === false
  && rel.copiloto.insights.some((i: any) => i.tipo === 'inadimplencia')
  && rel.copiloto.insights.some((i: any) => i.tipo === 'churn')
  && rel.copiloto.insights.some((i: any) => i.tipo === 'aniversario')
  && rel.copiloto.insights.some((i: any) => i.tipo === 'pre_cadastro'));
const relPersonal: any = await q.getRelatorios(userPersonal);
check('personal só vê clientes do escopo dele nos relatórios',
  relPersonal.engajamento.every((e: any) => e.clienteId !== cliente2Id));
const relB: any = await q.getRelatorios(userB);
check('relatórios do tenant B vazios (cross-tenant)',
  relB.engajamento.length === 0 && relB.renovacao.vencidas.length === 0
  && relB.copiloto.insights.length === 0);
await esperaErro('aluno não gerencia plataforma',
  () => q.criarPlataforma(userAluno as any, 'criar_pesquisa_nps', { titulo: 'X' }),
  'Aluno não gerencia');

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
