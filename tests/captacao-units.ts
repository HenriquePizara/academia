// Uso: npx tsx tests/captacao-units.ts
import {
  MODELOS_RETENCAO_PADRAO, PARQ_PERGUNTAS, agregarEstatisticas,
  checarAntiSpam, criarTokenFormulario, diasParaAniversario, mensagemRetencao, percentual,
  renderizarModeloRetencao, slugValido, validarLeadExperimental,
  validarPreAvaliacao,
} from '../src/lib/captacao';
import { RATE_LIMITS, SlidingWindowRateLimiter, chavePublico } from '../src/lib/rate-limit';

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

const HOJE = '2026-12-19';
const AGORA = 1_800_000_000_000;

// PAR-Q / pré-avaliação
check('PAR-Q tem 7 perguntas', PARQ_PERGUNTAS.length === 7);
const pre = validarPreAvaliacao({
  nome: ' Ana Souza ', telefone: '(11) 99999-8888', email: 'ANA@exemplo.com',
  objetivo: 'Emagrecer', historicoTreino: 'Musculação 2x/semana',
  parq: [false, false, false, false, false, false, false],
});
check('pre valida normaliza contato', pre.nome === 'Ana Souza'
  && pre.telefone === '5511999998888' && pre.email === 'ana@exemplo.com'
  && pre.parqAlerta === false);
check('pre com sim acende alerta', validarPreAvaliacao({
  nome: 'Beto', telefone: '11988887777', objetivo: 'Outro',
  parq: [false, true, false, false, false, false, false],
}).parqAlerta === true);
lanca('pre sem contato lanca', () => validarPreAvaliacao({
  nome: 'Ana', objetivo: 'Emagrecer', parq: Array(7).fill(false),
}));
lanca('pre sem objetivo lanca', () => validarPreAvaliacao({
  nome: 'Ana', telefone: '11999998888', parq: Array(7).fill(false),
}));
lanca('pre parq incompleto lanca', () => validarPreAvaliacao({
  nome: 'Ana', telefone: '11999998888', objetivo: 'Emagrecer', parq: [true, false],
}));
lanca('pre parq nao-booleano lanca', () => validarPreAvaliacao({
  nome: 'Ana', telefone: '11999998888', objetivo: 'Emagrecer',
  parq: ['sim', false, false, false, false, false, false],
}));
lanca('pre email invalido lanca', () => validarPreAvaliacao({
  nome: 'Ana', email: 'nao-e-email', objetivo: 'Emagrecer', parq: Array(7).fill(false),
}));
lanca('pre telefone invalido lanca', () => validarPreAvaliacao({
  nome: 'Ana', telefone: '123', objetivo: 'Emagrecer', parq: Array(7).fill(false),
}));

// Lead experimental
const lead = validarLeadExperimental({
  nome: 'Carlos', telefone: '11 97777-6666', horarioPreferido: '18:30',
  dataPreferida: '2026-12-21',
}, HOJE);
check('lead com data e hora', lead.dataPreferida === '2026-12-21'
  && lead.horarioPreferido === '18:30' && lead.telefone === '5511977776666');
check('lead so horario preferido', validarLeadExperimental({
  nome: 'Carlos', email: 'c@exemplo.com', horarioPreferido: 'Noite (18h–22h)',
}, HOJE).dataPreferida === null);
lanca('lead sem horario nem data lanca', () => validarLeadExperimental({
  nome: 'Carlos', email: 'c@exemplo.com',
}, HOJE));
lanca('lead data passada lanca', () => validarLeadExperimental({
  nome: 'Carlos', email: 'c@exemplo.com', dataPreferida: '2026-12-18',
}, HOJE));
lanca('lead data distante lanca', () => validarLeadExperimental({
  nome: 'Carlos', email: 'c@exemplo.com', dataPreferida: '2027-06-01',
}, HOJE));

// Anti-spam + slug + rate limit público
check('anti-spam ok apos tempo minimo',
  checarAntiSpam({ site: '', formularioAbertoEm: AGORA - 10_000 }, AGORA) === null);
check('anti-spam honeypot recusa',
  checarAntiSpam({ site: 'http://spam', formularioAbertoEm: AGORA - 10_000 }, AGORA) !== null);
check('anti-spam rapido demais recusa',
  checarAntiSpam({ formularioAbertoEm: AGORA - 100 }, AGORA) !== null);
check('anti-spam sem carimbo recusa', checarAntiSpam({}, AGORA) !== null);
{
  const token = criarTokenFormulario('segredo-teste', AGORA - 10_000);
  check('anti-spam token assinado ok',
    checarAntiSpam({ formularioToken: token }, AGORA, 'segredo-teste') === null);
  check('anti-spam token forjado recusa',
    checarAntiSpam({ formularioToken: `${AGORA - 10_000}.forjado` }, AGORA, 'segredo-teste') !== null);
  check('anti-spam token rapido recusa',
    checarAntiSpam(
      { formularioToken: criarTokenFormulario('segredo-teste', AGORA - 100) },
      AGORA, 'segredo-teste') !== null);
  check('anti-spam carimbo cliente sem token recusa',
    checarAntiSpam({ formularioAbertoEm: AGORA - 10_000 }, AGORA, 'segredo-teste') !== null);
}
check('slug valido', slugValido('academia') && slugValido('minha-academia-2'));
check('slug invalido', !slugValido('Academia') && !slugValido('../etc')
  && !slugValido('') && !slugValido('a b'));
{
  const rl = new SlidingWindowRateLimiter();
  const chave = chavePublico('1.2.3.4', 'academia', 'pre-avaliacao');
  let liberadas = 0;
  for (let i = 0; i < RATE_LIMITS.publico.limit; i++) {
    if (rl.consume(chave, RATE_LIMITS.publico.limit, RATE_LIMITS.publico.windowMs, AGORA + i).allowed) liberadas++;
  }
  check('rate limit publico libera ate o limite', liberadas === RATE_LIMITS.publico.limit);
  check('rate limit publico bloqueia acima',
    !rl.consume(chave, RATE_LIMITS.publico.limit, RATE_LIMITS.publico.windowMs, AGORA + 99).allowed);
  check('rate limit publico isola slug',
    rl.consume(chavePublico('1.2.3.4', 'outra', 'pre-avaliacao'),
      RATE_LIMITS.publico.limit, RATE_LIMITS.publico.windowMs, AGORA).allowed);
}

// Aniversário
check('aniversario hoje', diasParaAniversario('1990-12-19', HOJE) === 0);
check('aniversario em 7 dias', diasParaAniversario('1990-12-26', HOJE) === 7);
check('aniversario ja passou vira ano', diasParaAniversario('1990-12-18', HOJE) === 364);
check('aniversario 29/02 em ano comum', diasParaAniversario('2000-02-29', '2027-02-20') === 8);
check('aniversario sem data', diasParaAniversario(null, HOJE) === null);

// Modelos de retenção
check('modelo renderiza {nome} e {academia}',
  renderizarModeloRetencao('Oi {primeiro_nome}, bem-vindo a {academia}!',
    { nome: 'Maria Silva', academia: 'Academia X' }) === 'Oi Maria, bem-vindo a Academia X!');
check('modelo renderiza {{nome}} da Fase 5',
  renderizarModeloRetencao('Oi {{nome}}', { nome: 'Maria Silva' }) === 'Oi Maria Silva');
check('modelo cobranca valor e vencimento',
  renderizarModeloRetencao(MODELOS_RETENCAO_PADRAO.cobranca, {
    nome: 'João', academia: 'Academia', valorCentavos: 14990, vencimento: '2026-12-10',
  }).includes('149,90') && renderizarModeloRetencao(
    MODELOS_RETENCAO_PADRAO.cobranca,
    { nome: 'João', academia: 'Academia', valorCentavos: 14990, vencimento: '2026-12-10' },
  ).includes('10/12/2026'));
check('modelo variavel sem valor fica',
  renderizarModeloRetencao('Oi {nome} {valor}', { nome: 'Ana' }) === 'Oi Ana {valor}');
const msg = mensagemRetencao('aniversario', null, {
  nome: 'Maria Silva', academia: 'Academia', telefone: '(11) 99999-8888',
});
check('mensagem wa.me manual', msg.envioManual === true
  && (msg.whatsappLink ?? '').startsWith('https://wa.me/5511999998888?text=')
  && msg.texto.includes('Maria'));
check('mensagem sem telefone sem link',
  mensagemRetencao('lembrete', null, { nome: 'Ana', academia: 'A' }).whatsappLink === null);

// Estatísticas
check('percentual', percentual(3, 4) === 75 && percentual(1, 0) === null);
const stats = agregarEstatisticas({
  hojeISO: HOJE,
  clientes: [
    { etapa: 'EM_ACOMPANHAMENTO', createdAt: '2026-12-10T10:00:00Z', ultimoRegistro: HOJE },
    { etapa: 'EM_ACOMPANHAMENTO', createdAt: '2026-10-01T10:00:00Z', ultimoRegistro: '2026-12-01' },
    { etapa: 'EM_ATENDIMENTO', createdAt: '2026-12-18T10:00:00Z', ultimoRegistro: null },
    { etapa: 'PRE_CADASTRO', createdAt: '2026-12-19T10:00:00Z', ultimoRegistro: null },
    { etapa: 'INATIVO', createdAt: '2026-01-01T10:00:00Z', ultimoRegistro: null },
  ],
  diario: [
    { data: HOJE, treinoFeito: true },
    { data: '2026-12-18', treinoFeito: false },
    { data: '2026-10-15', treinoFeito: true },
  ],
  transacoes: [
    { tipo: 'RECEITA', status: 'PENDENTE', valorCentavos: 14990, vencimento: '2026-12-10' },
    { tipo: 'RECEITA', status: 'PENDENTE', valorCentavos: 5000, vencimento: '2026-12-25' },
    { tipo: 'RECEITA', status: 'PAGO', valorCentavos: 14990, vencimento: '2026-11-10' },
  ],
  execucoes30d: 4,
});
check('stats ativos/leads/inativos', stats.ativos === 3 && stats.leads === 1 && stats.inativos === 1);
check('stats novos 30/90', stats.novos30d === 3 && stats.novos90d === 4);
check('stats frequencia', stats.frequencia.registros30d === 2
  && stats.frequencia.treinos30d === 1 && stats.frequencia.registros90d === 3
  && stats.frequencia.execucoes30d === 4);
check('stats retencao', stats.retencao.emDia === 1 && stats.retencao.sumidos === 2
  && stats.retencao.percentualRetidos === 33);
check('stats inadimplencia so vencida', stats.inadimplencia.quantidade === 1
  && stats.inadimplencia.valorCentavos === 14990);
check('stats serie meses 6', stats.serieNovosPorMes.length === 6
  && stats.serieNovosPorMes[5].novos === 3);
check('stats serie semanas 8', stats.serieFrequenciaSemanal.length === 8
  && stats.serieFrequenciaSemanal[7].registros === 2);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
