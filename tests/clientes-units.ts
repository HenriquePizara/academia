// Uso: npx tsx tests/clientes-units.ts
import {
  ehAniversariante, filtrarClientes, gerarCsvClientes, idadeEm, isPreCadastro,
  lerCsvImportacao, parseAlturaCm, parseCsv, parseDataNascimento, parseEtapa,
  parseSexo, validarCliente, type ClienteFiltravel,
} from '../src/lib/clientes';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

// etapas / sexo / altura / datas
check('etapa por código', parseEtapa('EM_ATENDIMENTO') === 'EM_ATENDIMENTO');
check('etapa por rótulo', parseEtapa('Em acompanhamento') === 'EM_ACOMPANHAMENTO');
check('etapa pré-cadastro com acento', parseEtapa('pré-cadastro') === 'PRE_CADASTRO');
check('etapa inválida', parseEtapa('voando') === null);
check('pré-cadastro é lead', isPreCadastro('PRE_CADASTRO') && !isPreCadastro('AGUARDANDO'));
check('sexo M/F', parseSexo('M') === 'MASCULINO' && parseSexo('feminino') === 'FEMININO');
check('sexo vazio não informado', parseSexo('') === 'NAO_INFORMADO');
check('sexo inválido', parseSexo('x') === null);
check('altura cm', parseAlturaCm('175') === 175);
check('altura metros vírgula', parseAlturaCm('1,75') === 175);
check('altura fora da faixa', parseAlturaCm('300') === null && parseAlturaCm('abc') === null);
check('nascimento ISO', parseDataNascimento('1990-05-10') === '1990-05-10');
check('nascimento BR', parseDataNascimento('10/05/1990') === '1990-05-10');
check('nascimento inexistente', parseDataNascimento('31/02/1990') === null);
check('nascimento futuro', parseDataNascimento('2999-01-01') === null);

// aniversariante / idade
check('aniversariante do mês', ehAniversariante('1990-12-18', 12));
check('aniversariante dia exato', ehAniversariante('1990-12-18', 12, 18) && !ehAniversariante('1990-12-18', 12, 19));
check('aniversariante outro mês', !ehAniversariante('1990-12-18', 11));
check('aniversariante sem data', !ehAniversariante(null, 12));
check('idade antes do aniversário', idadeEm('1990-12-18', '2026-12-17') === 35);
check('idade no aniversário', idadeEm('1990-12-18', '2026-12-18') === 36);

// validação de cliente
const ok = validarCliente({
  nome: 'Maria Silva', email: 'MARIA@Exemplo.com', telefone: '(11) 97672-9229',
  data_nascimento: '10/05/1990', sexo: 'F', altura: '1,65', etapa: 'Aguardando',
  etiquetas: 'VIP|Online',
});
check('cliente válido normaliza', ok.ok && ok.dados.email === 'maria@exemplo.com'
  && ok.dados.telefone === '5511976729229' && ok.dados.dataNascimento === '1990-05-10'
  && ok.dados.alturaCm === 165 && ok.dados.etapa === 'AGUARDANDO'
  && ok.dados.etiquetas.join(',') === 'VIP,Online');
const semNome = validarCliente({ nome: 'A' });
check('sem nome rejeita', !semNome.ok && semNome.motivos.length >= 1);
const ruim = validarCliente({ nome: 'João', email: 'sem-arroba', telefone: '123', etapa: '???' });
check('múltiplos motivos', !ruim.ok && ruim.motivos.length === 3);
const minimo = validarCliente({ nome: 'Lead Novo' });
check('lead mínimo vira pré-cadastro', minimo.ok && minimo.dados.etapa === 'PRE_CADASTRO'
  && minimo.dados.sexo === 'NAO_INFORMADO');

// filtros
const base: ClienteFiltravel[] = [
  { nome: 'Maria Silva', email: 'maria@exemplo.com', telefone: '5511976729229', dataNascimento: '1990-12-18', etapa: 'EM_ATENDIMENTO', personalId: 'p1', etapaResponsavelId: 'p2', etiquetaIds: ['vip'] },
  { nome: 'João Souza', email: 'joao@exemplo.com', telefone: '5511988887777', dataNascimento: '1985-03-02', etapa: 'PRE_CADASTRO', personalId: null, etapaResponsavelId: null, etiquetaIds: [] },
  { nome: 'Ana Lima', email: null, telefone: null, dataNascimento: '2000-12-01', etapa: 'INATIVO', personalId: 'p2', etapaResponsavelId: null, etiquetaIds: ['vip', 'online'] },
];
check('filtro busca nome sem acento', filtrarClientes(base, { busca: 'joao' }).length === 1);
check('filtro busca e-mail', filtrarClientes(base, { busca: 'maria@' }).length === 1);
check('filtro busca telefone', filtrarClientes(base, { busca: '97672' }).length === 1);
check('filtro etapa', filtrarClientes(base, { etapa: 'INATIVO' })[0]?.nome === 'Ana Lima');
check('filtro etiqueta', filtrarClientes(base, { etiquetaId: 'vip' }).length === 2);
check('filtro responsável personal ou etapa', filtrarClientes(base, { responsavelId: 'p2' }).length === 2);
check('filtro aniversariante mês', filtrarClientes(base, { aniversarianteMes: 12 }).length === 2);
check('filtro aniversariante dia', filtrarClientes(base, { aniversarianteMes: 12, aniversarianteDia: 18 }).length === 1);
check('filtro pré-cadastros', filtrarClientes(base, { somentePreCadastros: true })[0]?.nome === 'João Souza');
check('filtros combinados', filtrarClientes(base, { etiquetaId: 'vip', aniversarianteMes: 12, etapa: 'EM_ATENDIMENTO' }).length === 1);

// CSV exportar -> importar (ida e volta)
const csv = gerarCsvClientes([{
  nome: 'Maria; Silva', email: 'maria@exemplo.com', telefone: '5511976729229',
  dataNascimento: '1990-12-18', sexo: 'FEMININO', alturaCm: 165,
  etapa: 'EM_ATENDIMENTO', etiquetas: ['VIP', 'Online'], observacoes: 'Obs "aspas"',
}]);
check('csv tem BOM e cabeçalho', csv.startsWith('\uFEFFnome;email;telefone'));
const volta = lerCsvImportacao(csv);
check('csv ida e volta', volta.erroCabecalho === null && volta.validas.length === 1
  && volta.validas[0].dados.nome === 'Maria; Silva'
  && volta.validas[0].dados.observacoes === 'Obs "aspas"'
  && volta.validas[0].dados.etiquetas.join(',') === 'VIP,Online');

// CSV importar com rejeições
const importacao = lerCsvImportacao([
  'nome,email,telefone,data_nascimento,sexo,altura_cm,etapa,etiquetas,observacoes',
  'Carlos,carlos@exemplo.com,11911112222,01/02/1995,M,180,AGUARDANDO,,',
  ',sem-nome@exemplo.com,,,,,,,',
  'Duplicado,carlos@exemplo.com,,,,,,,',
  'Errado,email-invalido,123,31/02/1990,X,999,VOANDO,,',
].join('\n'));
check('importação aceita vírgula e data BR', importacao.validas.length === 1
  && importacao.validas[0].dados.dataNascimento === '1995-02-01');
check('importação rejeita 3 linhas', importacao.rejeitadas.length === 3);
check('rejeitada sem nome linha 3', importacao.rejeitadas.some((r) => r.linha === 3));
check('rejeitada e-mail repetido', importacao.rejeitadas.some((r) => r.motivos.join(' ').includes('repetido')));
check('rejeitada com vários motivos', importacao.rejeitadas.some((r) => r.linha === 5 && r.motivos.length >= 4));
check('cabeçalho sem nome', lerCsvImportacao('email;telefone\na@b.com;123').erroCabecalho !== null);
check('arquivo vazio', lerCsvImportacao('').erroCabecalho !== null);
check('parseCsv aspas e quebra', parseCsv('a;b\n"x\ny";2').length === 2);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
