-- Fase 1 — multi-academia (08/12/2026). Gerada por `drizzle-kit generate`
-- a partir de src/db/schema.ts e REORDENADA à mão para não quebrar em
-- banco com dados: as colunas academia_id entram como anuláveis, recebem
-- backfill para a academia padrão e só depois viram NOT NULL.
-- Backfill: todos os dados atuais vão para a academia padrão
-- (id 00000000-0000-0000-0000-000000000001, slug 'academia'), sem apagar nada.
-- O e-mail deixa de ser único global e passa a ser único POR academia.
-- NÃO rodar em produção sem backup. Depois de aplicar, rodar `npm run seed`
-- para criar o usuário admin demo.
CREATE TABLE "academias" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nome" varchar(255) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"ativa" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "academias" ("id", "nome", "slug") VALUES ('00000000-0000-0000-0000-000000000001', 'Academia', 'academia') ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
ALTER TABLE "exercicios" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
ALTER TABLE "treinos" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
ALTER TABLE "execucoes" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
ALTER TABLE "anamneses" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
ALTER TABLE "consentimentos" ADD COLUMN "academia_id" uuid;
--> statement-breakpoint
UPDATE "users" SET "academia_id" = '00000000-0000-0000-0000-000000000001' WHERE "academia_id" IS NULL;
--> statement-breakpoint
UPDATE "exercicios" e SET "academia_id" = u."academia_id" FROM "users" u WHERE e."owner_id" = u."id" AND e."academia_id" IS NULL;
--> statement-breakpoint
UPDATE "treinos" t SET "academia_id" = u."academia_id" FROM "users" u WHERE t."aluno_id" = u."id" AND t."academia_id" IS NULL;
--> statement-breakpoint
UPDATE "execucoes" e SET "academia_id" = u."academia_id" FROM "users" u WHERE e."aluno_id" = u."id" AND e."academia_id" IS NULL;
--> statement-breakpoint
UPDATE "anamneses" a SET "academia_id" = u."academia_id" FROM "users" u WHERE a."aluno_id" = u."id" AND a."academia_id" IS NULL;
--> statement-breakpoint
UPDATE "consentimentos" c SET "academia_id" = u."academia_id" FROM "users" u WHERE c."user_id" = u."id" AND c."academia_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "exercicios" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "treinos" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "execucoes" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "anamneses" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "consentimentos" ALTER COLUMN "academia_id" SET NOT NULL;
--> statement-breakpoint
DROP INDEX "users_email_key";
--> statement-breakpoint
ALTER TABLE "execucoes" ALTER COLUMN "carga_real" SET DATA TYPE numeric(10, 2);
--> statement-breakpoint
CREATE UNIQUE INDEX "academias_slug_key" ON "academias" USING btree ("slug");
--> statement-breakpoint
CREATE INDEX "academias_ativa_idx" ON "academias" USING btree ("ativa");
--> statement-breakpoint
ALTER TABLE "anamneses" ADD CONSTRAINT "anamneses_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "consentimentos" ADD CONSTRAINT "consentimentos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "execucoes" ADD CONSTRAINT "execucoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "exercicios" ADD CONSTRAINT "exercicios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "treinos" ADD CONSTRAINT "treinos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "anamneses_academia_id_idx" ON "anamneses" USING btree ("academia_id");
--> statement-breakpoint
CREATE INDEX "consentimentos_academia_id_idx" ON "consentimentos" USING btree ("academia_id");
--> statement-breakpoint
CREATE INDEX "execucoes_academia_id_idx" ON "execucoes" USING btree ("academia_id");
--> statement-breakpoint
CREATE INDEX "exercicios_academia_id_idx" ON "exercicios" USING btree ("academia_id");
--> statement-breakpoint
CREATE INDEX "treinos_academia_id_idx" ON "treinos" USING btree ("academia_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "users_academia_email_key" ON "users" USING btree ("academia_id","email");
--> statement-breakpoint
CREATE INDEX "users_academia_id_idx" ON "users" USING btree ("academia_id");
