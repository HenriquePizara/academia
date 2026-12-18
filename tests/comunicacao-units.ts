// Uso: npx tsx tests/comunicacao-units.ts
import {
  isComunicacaoTipo, isPresencaStatus, linkWhatsAppTemplate,
  renderizarTemplate, totalNaoLidas, validarEvento, variaveisDoTemplate,
} from '../src/lib/comunicacao';

let pass = 0, fail = 0;
function check(nome: string, cond: boolean) {
  if (cond) { pass++; console.log(`ok - ${nome}`); }
  else { fail++; console.log(`FALHOU - ${nome}`); }
}

check('tipo de comunicação válido', isComunicacaoTipo('evento') && isComunicacaoTipo('render_template'));
check('tipo de comunicação inválido', !isComunicacaoTipo('disparar_whatsapp') && !isComunicacaoTipo(42));
check('status de presença válido', isPresencaStatus('CONFIRMADO') && isPresencaStatus('RECUSADO'));
check('status de presença inválido', !isPresencaStatus('confirmado') && !isPresencaStatus(null));
check('variáveis do template', variaveisDoTemplate('Oi {{nome}} da {{ academia }} {{nome}}').join(',') === 'nome,academia');
check('render substitui variáveis',
  renderizarTemplate('Olá, {{primeiro_nome}}! Aqui é {{personal}}, da {{academia}}.',
    { nome: 'Maria Silva', personal: 'Carlos', academia: 'Academia A' })
  === 'Olá, Maria! Aqui é Carlos, da Academia A.');
check('render mantém variável desconhecida',
  renderizarTemplate('Oi {{nome}} {{plano}}', { nome: 'Maria' }) === 'Oi Maria {{plano}}');
check('render sem valor mantém marcador',
  renderizarTemplate('Oi {{nome}}', {}) === 'Oi {{nome}}');
const link = linkWhatsAppTemplate('(11) 97672-9229', 'Olá, Maria!');
check('wa.me manual com telefone válido', link === 'https://wa.me/5511976729229?text=Ol%C3%A1%2C%20Maria!');
check('wa.me null sem telefone', linkWhatsAppTemplate(null, 'Oi') === null);
check('wa.me null com telefone inválido', linkWhatsAppTemplate('123', 'Oi') === null);
check('evento válido', validarEvento({ titulo: 'Aula', data: '2026-12-20', horaInicio: '7:00', horaFim: '08:00' }).ok);
check('evento sem título inválido', !validarEvento({ data: '2026-12-20' }).ok);
check('evento data inválida', !validarEvento({ titulo: 'Aula', data: '2026-02-30' }).ok);
check('evento fim antes do início inválido',
  !validarEvento({ titulo: 'Aula', data: '2026-12-20', horaInicio: '08:00', horaFim: '07:00' }).ok);
check('total de não lidas soma', totalNaoLidas(2, 3) === 5);
check('total de não lidas ignora negativo', totalNaoLidas(-1, 2) === 2);

console.log(`\n${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
