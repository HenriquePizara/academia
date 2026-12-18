// Integração Fase 5 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://...@127.0.0.1:PORTA/banco npx tsx tests/comunicacao-integracao.ts
// Aplica as migrations 0000-0008 num banco vazio e exercita a comunicação.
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
check('migration 0008 aplicada', arquivos.some((f) => f.startsWith('0008')));
const tabelas = await sql`
  select table_name from information_schema.tables where table_schema = 'public'
  and table_name in ('agenda_eventos','agenda_participantes','conversas','mensagens',
    'feed_posts','feed_curtidas','feed_comentarios','templates_mensagem','notificacoes')`;
check('9 tabelas de comunicação criadas', tabelas.length === 9);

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
const personalB = await usuario(acadB.id, 'personal@b.com', 'Personal B', 'personal');
const [clienteRow] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, telefone, etapa)
  values (${acadA.id}, ${alunoA}, ${personalA}, 'Maria Silva', 'maria@exemplo.com', '(11) 97672-9229', 'EM_ACOMPANHAMENTO')
  returning id`;
const clienteId = clienteRow.id as string;
const [cliente2Row] = await sql`
  insert into clientes (academia_id, user_id, personal_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA2}, ${personalA2}, 'João Souza', 'joao@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const cliente2Id = cliente2Row.id as string;
const alunoA3 = await usuario(acadA.id, 'aluno3@a.com', 'Ana Lima', 'aluno');
const [cliente3Row] = await sql`
  insert into clientes (academia_id, user_id, nome, email, etapa)
  values (${acadA.id}, ${alunoA3}, 'Ana Lima', 'ana@exemplo.com', 'EM_ACOMPANHAMENTO')
  returning id`;
const cliente3Id = cliente3Row.id as string;
await sql.end();

const q = await import('../src/lib/comunicacao-queries');
const bq = await import('../src/lib/bibliotecas-queries');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id, nome: 'Admin A' };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id, nome: 'Carlos Personal' };
const userOutro = { id: personalA2, role: 'personal' as const, academiaId: acadA.id, nome: 'Personal A2' };
const userAluno = { id: alunoA, role: 'aluno' as const, academiaId: acadA.id, nome: 'Maria Silva' };
const userAluno2 = { id: alunoA2, role: 'aluno' as const, academiaId: acadA.id, nome: 'João Souza' };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id, nome: 'Personal B' };

// Agenda: evento com convidado direto + grupo, aluno confirma presença
const grupo: any = await bq.criarBiblioteca(userAdmin, 'grupo', { nome: 'Turma das 6h' });
await bq.criarBiblioteca(userAdmin, 'grupo_membro', { grupoId: grupo.id, clienteId: cliente3Id });
const evento: any = await q.criarComunicacao(userPersonal, 'evento', {
  titulo: 'Aula de spinning', data: '2026-12-20', horaInicio: '07:00', horaFim: '08:00',
  local: 'Sala 2', clienteIds: [clienteId], grupoId: grupo.id,
});
check('evento criado com convidados direto + grupo', Boolean(evento?.id) && evento.convidados === 2);
const comAluno = await q.getComunicacao(userAluno);
check('aluno vê evento dele', comAluno.eventos.length === 1);
check('aluno notificado do evento', comAluno.notificacoes.some((n: any) => n.tipo === 'AGENDA'));
const presenca: any = await q.criarComunicacao(userAluno, 'confirmar_presenca',
  { eventoId: evento.id, status: 'CONFIRMADO' });
check('aluno confirma presença', presenca?.status === 'CONFIRMADO');
const comPersonal = await q.getComunicacao(userPersonal);
check('personal vê presença confirmada e notificação',
  comPersonal.eventos[0].participantes.some((p: any) => p.clienteId === clienteId && p.status === 'CONFIRMADO')
  && comPersonal.notificacoes.some((n: any) => n.tipo === 'PRESENCA'));

// Chat: treinador -> aluno (não lida), aluno responde, marcar lidas
await q.criarComunicacao(userPersonal, 'mensagem', { clienteId, texto: 'Oi, Maria! Como foi o treino?' });
let conversaAluno = await q.getConversa(userAluno, clienteId);
check('aluno recebe mensagem não lida', conversaAluno!.mensagens.length === 1 && conversaAluno!.naoLidas === 1);
await q.criarComunicacao(userAluno, 'mensagem', { texto: 'Foi ótimo!' });
let conversaPersonal = await q.getConversa(userPersonal, clienteId);
check('personal recebe resposta não lida', conversaPersonal!.mensagens.length === 2 && conversaPersonal!.naoLidas === 1);
const marcadas: any = await q.criarComunicacao(userPersonal, 'marcar_lidas', { clienteId });
conversaPersonal = await q.getConversa(userPersonal, clienteId);
check('marcar lidas zera não lidas do personal', marcadas.marcadas === 1 && conversaPersonal!.naoLidas === 0);
const comAluno2 = await q.getComunicacao(userAluno);
check('aluno notificado da mensagem', comAluno2.notificacoes.some((n: any) => n.tipo === 'MENSAGEM'));

// Feed: post do treinador, curtida toggle, comentário, moderação
const post: any = await q.criarComunicacao(userPersonal, 'post', { texto: 'Desafio novo no ar!' });
const curtida: any = await q.criarComunicacao(userAluno, 'curtida', { postId: post.id });
check('aluno curte post', curtida?.curtiu === true);
const descurtida: any = await q.criarComunicacao(userAluno, 'curtida', { postId: post.id });
check('curtida é toggle', descurtida?.curtiu === false);
await q.criarComunicacao(userAluno, 'curtida', { postId: post.id });
const comentario: any = await q.criarComunicacao(userAluno, 'comentario',
  { postId: post.id, texto: 'Bora!' });
check('aluno comenta post', Boolean(comentario?.id));
const postAluno: any = await q.criarComunicacao(userAluno, 'post', { texto: 'Bati meu recorde!' });
check('outro aluno não exclui post alheio',
  !(await q.excluirComunicacao(userAluno2, 'post', postAluno.id)));
check('admin modera post do aluno', await q.excluirComunicacao(userAdmin, 'post', postAluno.id));
const feedFinal = await q.getComunicacao(userAluno);
check('feed com curtida e comentário',
  feedFinal.feed.length === 1 && feedFinal.feed[0].curtidas === 1
  && feedFinal.feed[0].comentarios.length === 1 && feedFinal.feed[0].euCurti === true);

// Template: criar, renderizar com variáveis, wa.me só manual
const template: any = await q.criarComunicacao(userPersonal, 'template', {
  nome: 'Boas-vindas', categoria: 'retenção',
  texto: 'Olá, {{primeiro_nome}}! Aqui é {{personal}}, da {{academia}}.',
});
const render: any = await q.criarComunicacao(userPersonal, 'render_template',
  { templateId: template.id, clienteId });
check('template renderizado com variáveis',
  render?.texto === 'Olá, Maria! Aqui é Carlos Personal, da Academia A.');
check('wa.me manual gerado sem disparo',
  render?.envioManual === true
  && String(render?.whatsappLink).startsWith('https://wa.me/5511976729229?text='));
const renderSemTel: any = await q.criarComunicacao(userAdmin, 'render_template',
  { templateId: template.id, clienteId: cliente2Id });
check('cliente sem telefone não gera wa.me', renderSemTel?.whatsappLink === null);

// Notificações: marcar lidas
const antes = await q.getComunicacao(userAluno);
check('aluno tem notificações não lidas', antes.notificacoesNaoLidas > 0);
await q.criarComunicacao(userAluno, 'notificacao_lida', {});
const depois = await q.getComunicacao(userAluno);
check('notificações marcadas como lidas', depois.notificacoesNaoLidas === 0);

// Permissões e isolamento
let alunoCriouEvento = false;
try { await q.criarComunicacao(userAluno, 'evento', { titulo: 'X', data: '2026-12-21' }); }
catch { alunoCriouEvento = true; }
check('aluno não cria evento', alunoCriouEvento);
let alunoCriouTemplate = false;
try { await q.criarComunicacao(userAluno, 'template', { nome: 'X', texto: 'Oi' }); }
catch { alunoCriouTemplate = true; }
check('aluno não cria template', alunoCriouTemplate);
check('personal de outro cliente não manda mensagem nele',
  (await q.criarComunicacao(userOutro, 'mensagem', { clienteId, texto: 'Oi' })) === null);
check('outro aluno não vê conversa alheia',
  (await q.getConversa(userAluno2, clienteId)) === null);
const comB = await q.getComunicacao(userB);
check('outro tenant vê comunicação vazia',
  comB.eventos.length === 0 && comB.feed.length === 0 && comB.templates.length === 0);
check('outro tenant não exclui post', !(await q.excluirComunicacao(userB, 'post', post.id)));
check('outro tenant não renderiza template',
  (await q.criarComunicacao(userB, 'render_template', { templateId: template.id, clienteId })) === null);
const comAdmin = await q.getComunicacao(userAdmin);
check('admin vê agenda/feed/templates do tenant',
  comAdmin.eventos.length === 1 && comAdmin.feed.length === 1 && comAdmin.templates.length === 1);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
