import type { APIRoute } from 'astro';
import { isFavoritoTipo } from '../../../../../lib/nutricao';
import {
  alternarFavorito, buscarAlimentos, criarCalculoEnergetico, criarReceita,
  definirDietaAtiva, duplicarDieta, equivalentesDoAlimento, listarCalculos,
  listarFavoritos, listarReceitas, salvarDietaComoModelo, salvarDietaCompleta,
} from '../../../../../lib/nutricao-queries';
import {
  erroResposta, naoEncontrado, semAcesso, treinadorCrm,
} from '../../../../../lib/clientes-http';

// Fase B (WebDiet) — editor de dieta e cálculo energético do cliente.
// GET ?busca= autocomplete de alimentos (base global + tenant);
// GET ?equivalentes=<alimentoId>&gramas= substitutos;
// GET sem params: cálculos, receitas e favoritos.
// POST { acao, dados }: salvar_dieta | ativar_dieta | duplicar_dieta |
// salvar_modelo | calculo | receita | favorito.
export const GET: APIRoute = async ({ cookies, params, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  try {
    const busca = url.searchParams.get('busca');
    if (busca !== null) {
      return Response.json({ alimentos: await buscarAlimentos(user, busca) });
    }
    const equivalentes = url.searchParams.get('equivalentes');
    if (equivalentes) {
      const gramas = Number(url.searchParams.get('gramas')) || 100;
      const lista = await equivalentesDoAlimento(user, equivalentes, gramas);
      return lista ? Response.json({ substitutos: lista }) : naoEncontrado();
    }
    const calculos = await listarCalculos(user, params.id!);
    if (!calculos) return naoEncontrado();
    const [receitas, favoritos] = await Promise.all([
      listarReceitas(user), listarFavoritos(user),
    ]);
    return Response.json({ calculos, receitas, favoritos });
  } catch (e) { return erroResposta(e); }
};

export const POST: APIRoute = async ({ cookies, params, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const body = await request.json().catch(() => null);
  const acao = body?.acao;
  const d = body?.dados ?? body ?? {};
  try {
    let resultado: unknown = null;
    switch (acao) {
      case 'salvar_dieta':
        resultado = await salvarDietaCompleta(user, params.id!, d);
        break;
      case 'ativar_dieta':
        resultado = await definirDietaAtiva(user, params.id!, String(d.planoId ?? ''), d.ativo !== false);
        break;
      case 'duplicar_dieta':
        resultado = await duplicarDieta(user, params.id!, String(d.planoId ?? ''));
        break;
      case 'salvar_modelo':
        resultado = await salvarDietaComoModelo(
          user, params.id!, String(d.planoId ?? ''), d.favorito === true);
        break;
      case 'calculo':
        resultado = await criarCalculoEnergetico(user, params.id!, d);
        break;
      case 'receita':
        resultado = await criarReceita(user, d);
        break;
      case 'favorito':
        if (!isFavoritoTipo(d.tipo) || !d.referenciaId) {
          return Response.json({ error: 'Favorito inválido' }, { status: 400 });
        }
        resultado = await alternarFavorito(user, d.tipo, String(d.referenciaId));
        break;
      default:
        return Response.json({ error: 'Ação inválida' }, { status: 400 });
    }
    return resultado
      ? Response.json({ success: true, resultado }, { status: 201 })
      : naoEncontrado();
  } catch (e) { return erroResposta(e); }
};
