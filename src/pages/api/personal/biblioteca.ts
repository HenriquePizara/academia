import type { APIRoute } from 'astro';
import { isBibliotecaTipo } from '../../../lib/bibliotecas';
import {
  aplicarModelo, atualizarProgresso, criarBiblioteca, excluirBiblioteca,
  getBiblioteca,
} from '../../../lib/bibliotecas-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../lib/clientes-http';
import { temPermissao } from '../../../lib/plataforma-queries';

// Fase 4 biblioteca do treinador: GET devolve modelos/técnicas/cursos/
// grupos/desafios do tenant; POST cria por `tipo`, aplica modelo
// (tipo=aplicar_modelo) ou atualiza progresso (tipo=progresso);
// DELETE ?tipo=&registroId= exclui.
const naoEncontrado = () =>
  Response.json({ error: 'Registro não encontrado nesta academia' }, { status: 404 });

export const GET: APIRoute = async ({ cookies }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'biblioteca'))) {
    return Response.json({ error: 'Sem permissão de biblioteca nesta academia' }, { status: 403 });
  }
  return Response.json(await getBiblioteca(user));
};

export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'biblioteca'))) {
    return Response.json({ error: 'Sem permissão de biblioteca nesta academia' }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const dados = body?.dados ?? body ?? {};
  try {
    if (body?.tipo === 'aplicar_modelo') {
      if (!dados.modeloId || !dados.clienteId) {
        return Response.json({ error: 'modeloId e clienteId são obrigatórios' }, { status: 400 });
      }
      const aplicado = await aplicarModelo(user, dados.modeloId, dados.clienteId);
      return aplicado
        ? Response.json({ success: true, aplicado }, { status: 201 })
        : naoEncontrado();
    }
    if (body?.tipo === 'progresso') {
      if (!dados.participanteId) {
        return Response.json({ error: 'participanteId é obrigatório' }, { status: 400 });
      }
      const registro = await atualizarProgresso(user, dados.participanteId, dados.progresso);
      return registro ? Response.json({ success: true, registro }) : naoEncontrado();
    }
    if (!body || !isBibliotecaTipo(body.tipo)) {
      return Response.json({ error: 'Tipo de registro inválido' }, { status: 400 });
    }
    const registro = await criarBiblioteca(user, body.tipo, dados);
    return Response.json({ success: true, registro }, { status: 201 });
  } catch (e) { return erroResposta(e); }
};

export const DELETE: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  if (!(await temPermissao(user, 'biblioteca'))) {
    return Response.json({ error: 'Sem permissão de biblioteca nesta academia' }, { status: 403 });
  }
  const tipo = url.searchParams.get('tipo');
  const registroId = url.searchParams.get('registroId');
  if (!isBibliotecaTipo(tipo) || !registroId) {
    return Response.json({ error: 'tipo e registroId são obrigatórios' }, { status: 400 });
  }
  try {
    const ok = await excluirBiblioteca(user, tipo, registroId);
    return ok ? Response.json({ success: true }) : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
