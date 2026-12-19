// Fase B — semeia a base brasileira de alimentos (global, academiaId
// NULL) de forma idempotente. Uso: npx tsx scripts/seed-alimentos.ts
// A migration 0012 já insere o seed; este script serve para ambientes
// novos/reparo sem duplicar (confere por nome + fonte).
import 'dotenv/config';
import { and, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../src/db/client';
import { ALIMENTOS_SEED, FONTE_SEED } from '../src/lib/alimentos-seed';

async function main() {
  let inseridos = 0;
  for (const [nome, categoria, kcal, proteina, carbo, gordura, fibra, medida, medidaGramas]
    of ALIMENTOS_SEED) {
    const [existe] = await db.select({ id: schema.alimentos.id })
      .from(schema.alimentos)
      .where(and(
        isNull(schema.alimentos.academiaId),
        eq(schema.alimentos.nome, nome),
        eq(schema.alimentos.fonte, FONTE_SEED),
      )).limit(1);
    if (existe) continue;
    await db.insert(schema.alimentos).values({
      academiaId: null, nome, categoria, fonte: FONTE_SEED,
      porcao: '100 g', porcaoGramas: 100,
      kcal: String(kcal), proteinaG: String(proteina), carboG: String(carbo),
      gorduraG: String(gordura), fibraG: String(fibra),
      medidaCaseira: medida, medidaCaseiraGramas: medidaGramas,
    });
    inseridos++;
  }
  console.log(`Seed de alimentos: ${inseridos} inseridos, ${ALIMENTOS_SEED.length} no total da base.`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
