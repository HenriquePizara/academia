import type { APIRoute } from 'astro';
import { importarClientesCsv } from '../../../../lib/clientes-queries';
import { erroResposta, semAcesso, treinadorCrm } from '../../../../lib/clientes-http';

// Aceita o CSV cru (text/csv) ou JSON { csv: "..." }.
export const POST: APIRoute = async ({ cookies, request }) => {
  const user = await treinadorCrm(cookies);
  if (!user) return semAcesso();
  const tipo = request.headers.get('content-type') ?? '';
  let csv = '';
  if (tipo.includes('application/json')) {
    const body = await request.json().catch(() => null) as { csv?: string } | null;
    csv = body?.csv ?? '';
  } else {
    csv = await request.text().catch(() => '');
  }
  if (!csv.trim()) return Response.json({ error: 'CSV vazio' }, { status: 400 });
  try {
    const resultado = await importarClientesCsv(user, csv);
    if (resultado.erroCabecalho) {
      return Response.json({ error: resultado.erroCabecalho, ...resultado }, { status: 400 });
    }
    return Response.json({ success: true, ...resultado });
  } catch (e) { return erroResposta(e); }
};
