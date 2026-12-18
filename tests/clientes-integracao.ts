// Integração Fase 2 em PostgreSQL descartável.
// Uso: DATABASE_URL=postgres://... npx tsx tests/clientes-integracao.ts
// Aplica as migrations 0000-0005 num banco vazio e exercita o fluxo CRM.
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
const arquivos = readdirSync('drizzle')
  .filter((f) => f.endsWith('.sql'))
  .sort();
console.log('migrations:', arquivos.join(', '));
for (const arquivo of arquivos) {
  const conteudo = readFileSync(`drizzle/${arquivo}`, 'utf8');
  for (const stmt of conteudo.split('--> statement-breakpoint')) {
    const limpo = stmt.trim();
    if (limpo) await sql.unsafe(limpo);
  }
}
check('migrations 0000-0005 aplicadas', arquivos.some((f) => f.startsWith('0005')));

const tabelas = await sql`
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name in
    ('clientes','etiquetas','cliente_etiquetas','cliente_entregas')`;
check('4 tabelas CRM criadas', tabelas.length === 4);

// Seed: 2 academias (tenants), admin+personal+aluno na A, personal na B.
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
await sql.end();

const q = await import('../src/lib/clientes-queries');
const { gerarCsvClientes, validarCliente } = await import('../src/lib/clientes');
const userAdmin = { id: adminA, role: 'admin' as const, academiaId: acadA.id };
const userPersonal = { id: personalA, role: 'personal' as const, academiaId: acadA.id };
const userPersonal2 = { id: personalA2, role: 'personal' as const, academiaId: acadA.id };
const userB = { id: personalB, role: 'personal' as const, academiaId: acadB.id };

function dados(bruto: Record<string, string>) {
  const v = validarCliente(bruto);
  if (!v.ok) throw new Error(v.motivos.join('; '));
  return v.dados;
}

// Criar cliente completo com etiqueta e checklist
const maria = await q.criarCliente(userPersonal, {
  ...dados({
    nome: 'Maria Silva', email: 'maria@exemplo.com', telefone: '(11) 97672-9229',
    data_nascimento: '18/12/1990', sexo: 'F', altura: '1,65', etapa: 'EM_ATENDIMENTO',
    etiquetas: 'VIP', observacoes: 'Treina de manhã',
  }),
  userId: alunoA,
  etapaPrazo: '2026-12-20',
});
check('cliente criado com vínculo aluno/personal', Boolean(maria)
  && maria!.userId === alunoA && maria!.personalId === personalA);
check('checklist com 5 entregas', maria!.entregas.length === 5
  && maria!.entregas.every((e) => !e.concluida));
check('etiqueta criada e vinculada', maria!.etiquetas.map((e) => e.nome).join() === 'VIP');

// Pré-cadastro sem responsável + cliente de outro personal
const lead = await q.criarCliente(userAdmin, dados({ nome: 'Lead Novo', email: 'lead@exemplo.com' }));
check('lead nasce pré-cadastro', lead!.etapa === 'PRE_CADASTRO');
const doOutro = await q.criarCliente(userPersonal2, dados({ nome: 'Cliente do Outro', email: 'outro@exemplo.com' }));

// Visibilidade: personal vê os dele + sem responsável, não os do outro; admin vê todos
const listaPersonal = await q.listarClientes(userPersonal);
check('personal não vê cliente do outro', !listaPersonal.some((c) => c.id === doOutro!.id)
  && listaPersonal.some((c) => c.id === maria!.id)
  && listaPersonal.some((c) => c.id === lead!.id));
check('admin vê todos do tenant', (await q.listarClientes(userAdmin)).length === 3);
check('outro tenant não vê nada', (await q.listarClientes(userB)).length === 0);
check('getCliente de outro tenant é null', (await q.getCliente(userB, maria!.id)) === null);

// Filtros
check('filtro pré-cadastros', (await q.listarClientes(userAdmin, { somentePreCadastros: true })).length === 2);
check('filtro aniversariante dezembro', (await q.listarClientes(userAdmin, { aniversarianteMes: 12 })).length === 1);
check('filtro busca telefone', (await q.listarClientes(userAdmin, { busca: '97672' })).length === 1);
const vip = (await q.listarEtiquetas(acadA.id)).find((e) => e.nome === 'VIP')!;
check('filtro etiqueta', (await q.listarClientes(userAdmin, { etiquetaId: vip.id })).length === 1);
check('filtro responsável', (await q.listarClientes(userAdmin, { responsavelId: personalA })).length === 1);

// Etiquetas CRUD + N:N
const online = await q.criarEtiqueta(acadA.id, 'Online');
const vinculada = await q.vincularEtiqueta(userPersonal, maria!.id, online.id);
check('cliente com 2 etiquetas', vinculada!.etiquetas.length === 2);
const renomeada = await q.atualizarEtiqueta(acadA.id, online.id, { nome: 'Online Premium' });
check('etiqueta renomeada', renomeada?.nome === 'Online Premium');
const desvinculada = await q.desvincularEtiqueta(userPersonal, maria!.id, online.id);
check('etiqueta desvinculada', desvinculada!.etiquetas.length === 1);
check('etiqueta excluída', await q.excluirEtiqueta(acadA.id, online.id));

// Etapa + entrega
const etapa = await q.atualizarEtapa(userPersonal, lead!.id, {
  etapa: 'AGUARDANDO', responsavelId: personalA, prazo: '2026-12-22',
});
check('etapa com responsável e prazo', etapa!.etapa === 'AGUARDANDO'
  && etapa!.etapaResponsavelId === personalA && etapa!.etapaPrazo === '2026-12-22');
const entrega = await q.atualizarEntrega(userPersonal, maria!.id, {
  tipo: 'ANAMNESE', concluida: true, prazo: '2026-12-19', responsavelId: personalA,
});
check('entrega concluída com data', Boolean(entrega?.concluida && entrega?.concluidaEm));

// Edição completa
const editada = await q.atualizarCliente(userPersonal, maria!.id, {
  ...dados({ nome: 'Maria Silva Souza', email: 'maria@exemplo.com', altura: '166', etapa: 'EM_ACOMPANHAMENTO' }),
  personalId: personalA, userId: alunoA, etapaResponsavelId: personalA, etiquetaIds: [vip.id],
});
check('edição salva nome/altura/etapa', editada!.nome === 'Maria Silva Souza'
  && editada!.alturaCm === 166 && editada!.etapa === 'EM_ACOMPANHAMENTO');

// E-mail duplicado no tenant é recusado pelo banco
let duplicadoRecusado = false;
try {
  await q.criarCliente(userAdmin, dados({ nome: 'Clone', email: 'maria@exemplo.com' }));
} catch { duplicadoRecusado = true; }
check('e-mail duplicado no tenant recusado', duplicadoRecusado);

// Importar CSV com relatório de rejeitadas
const resultado = await q.importarClientesCsv(userAdmin, [
  'nome;email;telefone;data_nascimento;sexo;altura_cm;etapa;etiquetas;observacoes',
  'Carlos Importado;carlos@exemplo.com;11911112222;01/02/1995;M;180;AGUARDANDO;VIP|Novo;',
  'Sem Email Valido;invalido;;;;;;;',
  'Duplicada;maria@exemplo.com;;;;;;;',
].join('\n'));
check('importação importa 1', resultado.importados === 1);
check('importação rejeita 2 com motivos', resultado.rejeitados.length === 2
  && resultado.rejeitados.every((r) => r.motivos.length >= 1));
const carlos = (await q.listarClientes(userAdmin, { busca: 'carlos@' }))[0];
check('importado com etiquetas N:N', carlos?.etiquetas.map((e) => e.nome).sort().join() === 'Novo,VIP');

// Exportar filtrado
const filtrados = await q.listarClientes(userAdmin, { etiquetaId: vip.id });
const csv = gerarCsvClientes(filtrados.map((c) => ({ ...c, etiquetas: c.etiquetas.map((e) => e.nome) })));
check('export filtrado só VIP (2 clientes)', filtrados.length === 2
  && csv.includes('Maria Silva Souza') && csv.includes('Carlos Importado')
  && !csv.includes('Lead Novo'));

// Excluir
check('excluir cliente', await q.excluirCliente(userAdmin, lead!.id));
check('excluído some da lista', (await q.getCliente(userAdmin, lead!.id)) === null);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
