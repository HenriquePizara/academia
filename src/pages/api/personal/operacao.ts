import type { APIRoute } from 'astro';
import {
  adicionarHorarioTurma, atualizarTurma, cancelarMatricula, criarTurma,
  definirRankingOptin, frequenciaCliente, listaPresenca, marcarPresenca,
  matricularCliente, matriculasDaTurma, painelOperacao,
  progressaoCliente, registrarCarga, registrarCheckin,
  removerCheckin, removerHorarioTurma,
} from '../../../lib/operacao-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';

// Fase E — operação da academia (treinador): frequência/check-in,
// turmas/horários/capacidade, matrícula/espera, presença por aula,
// progressão de cargas e ranking opt-in. Isolamento tenant/papéis nas
// queries; aluno não acessa esta rota.
export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  try {
    const turmaId = url.searchParams.get('turmaId');
    const clienteId = url.searchParams.get('clienteId');
    if (turmaId && url.searchParams.get('presenca')) {
      const r = await listaPresenca(user, turmaId, url.searchParams.get('data'));
      return r ? Response.json(r)
        : Response.json({ error: 'Turma não encontrada nesta academia' }, { status: 404 });
    }
    if (turmaId) {
      const r = await matriculasDaTurma(user, turmaId);
      return r ? Response.json(r)
        : Response.json({ error: 'Turma não encontrada nesta academia' }, { status: 404 });
    }
    if (clienteId) {
      const [frequencia, progressao] = await Promise.all([
        frequenciaCliente(user, clienteId), progressaoCliente(user, clienteId),
      ]);
      return frequencia ? Response.json({ frequencia, progressao })
        : Response.json({ error: 'Cliente não encontrado nesta academia' }, { status: 404 });
    }
    return Response.json(await painelOperacao(user));
  } catch (e) { return erroResposta(e); }
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const dados = body?.dados ?? body ?? {};
  const naoEncontrado = (o: string) =>
    Response.json({ error: `${o} não encontrado(a) nesta academia` }, { status: 404 });
  try {
    switch (acao) {
      case 'checkin': {
        const r = await registrarCheckin(user, String(dados.clienteId ?? ''), dados);
        return r ? Response.json({ success: true, ...r }, { status: 201 })
          : naoEncontrado('Cliente');
      }
      case 'remover_checkin': {
        const ok = await removerCheckin(
          user, String(dados.clienteId ?? ''), dados.data);
        return ok ? Response.json({ success: true }) : naoEncontrado('Check-in');
      }
      case 'criar_turma':
        return Response.json(
          { success: true, turma: await criarTurma(user, dados) }, { status: 201 });
      case 'atualizar_turma': {
        const r = await atualizarTurma(user, String(dados.turmaId ?? ''), dados);
        return r ? Response.json({ success: true, turma: r }) : naoEncontrado('Turma');
      }
      case 'adicionar_horario': {
        const r = await adicionarHorarioTurma(user, String(dados.turmaId ?? ''), dados);
        return r ? Response.json({ success: true, horario: r }, { status: 201 })
          : naoEncontrado('Turma');
      }
      case 'remover_horario': {
        const ok = await removerHorarioTurma(user, String(dados.horarioId ?? ''));
        return ok ? Response.json({ success: true }) : naoEncontrado('Horário');
      }
      case 'matricular': {
        const r = await matricularCliente(
          user, String(dados.turmaId ?? ''), String(dados.clienteId ?? ''));
        return r ? Response.json({ success: true, ...r }, { status: 201 })
          : naoEncontrado('Turma ou cliente');
      }
      case 'cancelar_matricula': {
        const r = await cancelarMatricula(
          user, String(dados.turmaId ?? ''), String(dados.clienteId ?? ''));
        return r ? Response.json({ success: true, ...r })
          : naoEncontrado('Matrícula');
      }
      case 'presenca': {
        const r = await marcarPresenca(
          user, String(dados.turmaId ?? ''), String(dados.clienteId ?? ''),
          dados.data, dados.presente === true);
        return r ? Response.json({ success: true, presenca: r })
          : naoEncontrado('Turma ou cliente');
      }
      case 'carga': {
        const r = await registrarCarga(
          user, String(dados.clienteId ?? ''), String(dados.exercicioId ?? ''), dados);
        return r ? Response.json({ success: true, ...r }, { status: 201 })
          : naoEncontrado('Cliente ou exercício');
      }
      case 'ranking_optin': {
        const r = await definirRankingOptin(
          user, String(dados.clienteId ?? ''), dados.optin === true);
        return r ? Response.json({ success: true, cliente: r })
          : naoEncontrado('Cliente');
      }
      default:
        return Response.json({ error: 'Ação inválida' }, { status: 400 });
    }
  } catch (e) { return erroResposta(e); }
};
