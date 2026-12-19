// Uso: npx tsx tests/adesao-units.ts
import {
  checkBateuAlvo, diasEntre, podeAvisarRegistroHoje, podeEnviarLembrete,
  resumoUltimos7Dias, statusAdesao, streakChecks, validarMeta,
} from '../src/lib/adesao';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

const HOJE = '2026-12-19';

// Streak
check('streak hoje+ontem+anteontem', streakChecks(['2026-12-19', '2026-12-18', '2026-12-17'], HOJE) === 3);
check('streak tolera hoje nao marcado', streakChecks(['2026-12-18', '2026-12-17'], HOJE) === 2);
check('streak quebra com buraco', streakChecks(['2026-12-19', '2026-12-17'], HOJE) === 1);
check('streak zero sem check recente', streakChecks(['2026-12-10'], HOJE) === 0);
check('streak vazio', streakChecks([], HOJE) === 0);
check('streak ignora duplicado e futuro',
  streakChecks(['2026-12-19', '2026-12-19', '2026-12-25', '2026-12-18'], HOJE) === 2);
check('streak vira mes', streakChecks(['2026-12-01', '2026-11-30'], '2026-12-01') === 2);

// Status / churn
check('status em dia hoje', statusAdesao(HOJE, HOJE).status === 'em_dia');
check('status em dia 2 dias', statusAdesao('2026-12-17', HOJE).status === 'em_dia');
check('status atencao 3 dias', statusAdesao('2026-12-16', HOJE).status === 'atencao');
check('status atencao 6 dias', statusAdesao('2026-12-13', HOJE).status === 'atencao');
check('status sumiu 7 dias', statusAdesao('2026-12-12', HOJE).status === 'sumiu');
check('status sumiu dias contados', statusAdesao('2026-12-01', HOJE).diasSemRegistrar === 18);
check('status nunca', statusAdesao(null, HOJE).status === 'nunca'
  && statusAdesao(null, HOJE).diasSemRegistrar === null);
check('diasEntre', diasEntre('2026-12-01', HOJE) === 18 && diasEntre(HOJE, HOJE) === 0);

// Resumo 7 dias
const resumo = resumoUltimos7Dias([
  { data: '2026-12-19', refeicaoFeita: true, treinoFeito: true, pesoKg: '80.5' },
  { data: '2026-12-18', refeicaoFeita: true, treinoFeito: false, pesoKg: '81' },
  { data: '2026-12-13', refeicaoFeita: false, treinoFeito: true },
  { data: '2026-12-12', refeicaoFeita: true, treinoFeito: true, pesoKg: '82' },
], HOJE);
check('resumo registros 7d', resumo.registros7d === 3);
check('resumo refeicoes 7d', resumo.refeicoes7d === 2);
check('resumo treinos 7d', resumo.treinos7d === 2);
check('resumo ultimo peso', resumo.ultimoPesoKg === 80.5 && resumo.ultimoPesoData === '2026-12-19');
check('resumo sem peso', resumoUltimos7Dias([], HOJE).ultimoPesoKg === null);

// Validacao de meta
const metaAgua = validarMeta({ titulo: ' Beber água ', tipo: 'AGUA', alvo: '2000' });
check('meta agua unidade padrao', metaAgua.unidade === 'ml' && metaAgua.alvo === 2000
  && metaAgua.titulo === 'Beber água');
check('meta habito sem alvo', validarMeta({ titulo: 'Dormir cedo', tipo: 'SONO' }).unidade === 'h');
check('meta tipo invalido vira habito', validarMeta({ titulo: 'X', tipo: 'FOO' }).tipo === 'HABITO');
let lancou = false;
try { validarMeta({ titulo: '  ' }); } catch { lancou = true; }
check('meta sem titulo lanca', lancou);
lancou = false;
try { validarMeta({ titulo: 'X', alvo: '-5' }); } catch { lancou = true; }
check('meta alvo negativo lanca', lancou);

// Alvo do check
check('check sem alvo feito bate', checkBateuAlvo(true, null, null));
check('check valor >= alvo bate', checkBateuAlvo(true, '2100', '2000'));
check('check valor < alvo nao bate', !checkBateuAlvo(true, 1500, 2000));
check('check nao feito nao bate', !checkBateuAlvo(false, 3000, 2000));
check('check feito sem valor bate', checkBateuAlvo(true, null, 2000));

// Anti-spam
check('aviso registro primeira vez', podeAvisarRegistroHoje(null, HOJE));
check('aviso registro nao repete hoje', !podeAvisarRegistroHoje('2026-12-19T08:00:00Z', HOJE));
check('aviso registro libera dia seguinte', podeAvisarRegistroHoje('2026-12-18T23:00:00Z', HOJE));
check('lembrete primeira vez', podeEnviarLembrete(null, HOJE));
check('lembrete trava 1-2 dias', !podeEnviarLembrete('2026-12-18T10:00:00Z', HOJE)
  && !podeEnviarLembrete('2026-12-17T10:00:00Z', HOJE));
check('lembrete libera no 3o dia', podeEnviarLembrete('2026-12-16T10:00:00Z', HOJE));

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);
