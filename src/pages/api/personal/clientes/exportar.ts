import type { APIRoute } from 'astro';
import { gerarCsvClientes } from '../../../../lib/clientes';
import { listarClientes } from '../../../../lib/clientes-queries';
import { filtrosDaUrl, semAcesso, treinadorCrm } from '../../../../lib/clientes-http';

// Exporta a lista já filtrada (mesmos parâmetros da tela de clientes).
export const GET: APIRoute = async ({ cookies, url }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const clientes = await listarClientes(user, filtrosDaUrl(url));
  const csv = gerarCsvClientes(clientes.map((c) => ({
    ...c,
    etiquetas: c.etiquetas.map((e) => e.nome),
  })));
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="clientes.csv"',
    },
  });
};
