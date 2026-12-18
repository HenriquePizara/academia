// Uso: npx tsx tests/plataforma-units.ts
import {
  assinarPayload, assinaturaValida, calcularNps, diasAteAniversario,
  gerarChaveApi, gerarInsightsCopiloto, gerarSegredoWebhook, hashChaveApi,
  ipPrivado, isPermissao, mascararSegredo, permissaoPadrao,
  resolverPermissoes, scoreChurn, validarConfig, validarNotaNps,
  validarWebhook, validarWebhookUrl,
} from '../src/lib/plataforma';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

// Permissões: padrão compatível + revogação/concessão
check('admin tem tudo por padrão',
  permissaoPadrao('admin', 'integracoes') && permissaoPadrao('admin', 'configuracoes'));
check('personal mantém financeiro/biblioteca/comunicação/relatórios',
  permissaoPadrao('personal', 'financeiro') && permissaoPadrao('personal', 'biblioteca')
  && permissaoPadrao('personal', 'comunicacao') && permissaoPadrao('personal', 'relatorios'));
check('personal não nasce com configurações/integrações',
  !permissaoPadrao('personal', 'configuracoes') && !permissaoPadrao('personal', 'integracoes'));
check('aluno sem permissão de gestão', !permissaoPadrao('aluno', 'relatorios'));
const resolvido = resolverPermissoes('personal', [
  { permissao: 'financeiro', concedido: false },
  { permissao: 'integracoes', concedido: true },
]);
check('linha revoga e concede sobre o padrão',
  resolvido.financeiro === false && resolvido.integracoes === true
  && resolvido.biblioteca === true);
check('admin não é revogável nem por linha',
  resolverPermissoes('admin', [{ permissao: 'financeiro', concedido: false }]).financeiro === true);
check('permissão inválida recusada', !isPermissao('root') && isPermissao('relatorios'));

// Config
const cfg = validarConfig({
  nomeExibicao: ' Academia X ', corPrimaria: '#dc2626', moeda: 'brl',
  fusoHorario: 'America/Sao_Paulo', diasAlertaVencimento: 5,
  modulos: { loja: false },
});
check('config válida normaliza', cfg.ok && cfg.dados.corPrimaria === '#DC2626'
  && cfg.dados.moeda === 'BRL' && cfg.dados.modulos.loja === false
  && cfg.dados.modulos.financeiro === true);
check('cor inválida recusada', !validarConfig({ corPrimaria: 'vermelho' }).ok);
check('logo javascript recusado', !validarConfig({ logoUrl: 'javascript:alert(1)' }).ok);
check('fuso inválido recusado', !validarConfig({ fusoHorario: 'Marte/Olympus' }).ok);
check('moeda inválida recusada', !validarConfig({ moeda: 'REAL' }).ok);

// Chave de API / segredo / HMAC
const { chave, prefixo, hash } = gerarChaveApi();
check('chave tem prefixo wb_live_ e hash sha256',
  chave.startsWith('wb_live_') && prefixo === chave.slice(0, 16)
  && hash === hashChaveApi(chave) && hash.length === 64 && !hash.includes(chave));
check('chaves são únicas', gerarChaveApi().chave !== chave);
const segredo = gerarSegredoWebhook();
check('segredo webhook gerado e mascarado sem vazar',
  segredo.startsWith('whsec_') && mascararSegredo(segredo).includes('••••')
  && !mascararSegredo(segredo).includes(segredo.slice(6, -4)));
const corpo = JSON.stringify({ evento: 'teste' });
check('HMAC assina e valida', assinaturaValida(segredo, corpo, assinarPayload(segredo, corpo)));
check('HMAC recusa corpo adulterado',
  !assinaturaValida(segredo, '{"evento":"outro"}', assinarPayload(segredo, corpo)));
check('HMAC recusa segredo errado',
  !assinaturaValida(gerarSegredoWebhook(), corpo, assinarPayload(segredo, corpo)));

// SSRF
check('https público aceito', validarWebhookUrl('https://exemplo.com/hook').ok);
check('http recusado', !validarWebhookUrl('http://exemplo.com/hook').ok);
check('localhost recusado', !validarWebhookUrl('https://localhost/hook').ok);
check('127.0.0.1 recusado', !validarWebhookUrl('https://127.0.0.1/hook').ok);
check('10.x recusado', !validarWebhookUrl('https://10.0.0.5/hook').ok);
check('172.16.x recusado', !validarWebhookUrl('https://172.16.0.9/hook').ok);
check('192.168.x recusado', !validarWebhookUrl('https://192.168.1.1/hook').ok);
check('169.254 metadata recusado', !validarWebhookUrl('https://169.254.169.254/latest').ok);
check('IPv6 loopback recusado', !validarWebhookUrl('https://[::1]/hook').ok);
check('IPv6 ULA recusado', !validarWebhookUrl('https://[fd00::1]/hook').ok);
check('credencial embutida recusada', !validarWebhookUrl('https://user:pass@exemplo.com/hook').ok);
check('porta não-443 recusada', !validarWebhookUrl('https://exemplo.com:8443/hook').ok);
check('host sem domínio recusado', !validarWebhookUrl('https://intranet/hook').ok);
check('ipPrivado CGNAT e público', ipPrivado('100.64.0.1') && !ipPrivado('8.8.8.8')
  && ipPrivado('::ffff:127.0.0.1') && !ipPrivado('2606:4700:4700::1111'));
check('webhook sem evento válido recusado',
  !validarWebhook({ nome: 'X', url: 'https://exemplo.com/h', eventos: ['hack'] }).ok);
check('webhook válido com eventos filtrados', (() => {
  const v = validarWebhook({ nome: 'CRM', url: 'https://exemplo.com/h', eventos: 'teste,nps.resposta,hack' });
  return v.ok && v.dados.eventos.length === 2;
})());

// NPS
check('nota NPS válida/inválida', validarNotaNps(0) === 0 && validarNotaNps(10) === 10
  && validarNotaNps(11) === null && validarNotaNps(7.5) === null && validarNotaNps('x') === null);
const nps = calcularNps([10, 9, 8, 6, 0]);
check('NPS promotores/neutros/detratores', nps.promotores === 2 && nps.neutros === 1
  && nps.detratores === 2 && nps.nps === 0 && nps.media === 6.6);
check('NPS vazio é null', calcularNps([]).nps === null && calcularNps([]).respostas === 0);
check('NPS só promotores é 100', calcularNps([9, 10]).nps === 100);

// Churn / aniversário
const churnAlto = scoreChurn({
  clienteId: 'c1', nome: 'Maria', execucoes30d: 0, diario30d: 0,
  feedbacks30d: 0, presencas30d: 0, diasSemAtividade: 45,
  inadimplente: true, valorInadimplenteCentavos: 14990,
});
check('churn alto com motivos explicados', churnAlto.faixa === 'alto'
  && churnAlto.score === 100 && churnAlto.motivos.length === 3);
const churnBaixo = scoreChurn({
  clienteId: 'c2', nome: 'João', execucoes30d: 8, diario30d: 5,
  feedbacks30d: 1, presencas30d: 2, diasSemAtividade: 1,
  inadimplente: false, valorInadimplenteCentavos: 0,
});
check('churn baixo de cliente ativo', churnBaixo.faixa === 'baixo' && churnBaixo.score === 0);
check('aniversário hoje e futuro',
  diasAteAniversario('1990-12-18', '2026-12-18') === 0
  && diasAteAniversario('1990-12-25', '2026-12-18') === 7
  && diasAteAniversario('1990-01-05', '2026-12-18') === 18
  && diasAteAniversario(null, '2026-12-18') === null);

// Copiloto determinístico
const insights = gerarInsightsCopiloto({
  inadimplentes: { quantidade: 2, valorCentavos: 29980 },
  vencendoEmBreve: { quantidade: 1, dias: 7 },
  aniversariantes: [{ nome: 'Maria', emDias: 0 }],
  semTreinoRecente: [{ nome: 'João', dias: 20 }],
  semFeedbackRecente: [{ nome: 'Ana' }],
  churnAlto: [{ nome: 'Maria', score: 100, motivos: ['45 dias sem atividade'] }],
  preCadastrosParados: 3,
  nps: calcularNps([0, 2, 10]),
  formatarValor: (c) => `R$ ${(c / 100).toFixed(2)}`,
});
check('copiloto gera insights priorizados com link',
  insights.length >= 7 && insights[0].prioridade === 'alta'
  && insights.every((i) => i.href.startsWith('/app/')));
check('copiloto sem dados não inventa alerta', gerarInsightsCopiloto({
  inadimplentes: { quantidade: 0, valorCentavos: 0 },
  vencendoEmBreve: { quantidade: 0, dias: 7 },
  aniversariantes: [], semTreinoRecente: [], semFeedbackRecente: [],
  churnAlto: [], preCadastrosParados: 0, nps: calcularNps([]),
  formatarValor: String,
}).length === 0);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
