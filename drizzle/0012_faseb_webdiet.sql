CREATE TABLE "calculos_energeticos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"avaliacao_id" uuid,
	"equacao" varchar(20) DEFAULT 'MIFFLIN' NOT NULL,
	"sexo" varchar(12) NOT NULL,
	"idade" integer NOT NULL,
	"peso_kg" numeric(6, 2) NOT NULL,
	"altura_cm" integer NOT NULL,
	"fator_atividade" numeric(4, 3) NOT NULL,
	"objetivo" varchar(16) DEFAULT 'MANUTENCAO' NOT NULL,
	"ajuste_kcal" integer DEFAULT 0 NOT NULL,
	"tmb_kcal" integer NOT NULL,
	"gasto_total_kcal" integer NOT NULL,
	"meta_kcal" integer NOT NULL,
	"proteina_g" integer NOT NULL,
	"carbo_g" integer NOT NULL,
	"gordura_g" integer NOT NULL,
	"fibra_g" integer NOT NULL,
	"proteina_gkg" numeric(4, 2) NOT NULL,
	"gordura_gkg" numeric(4, 2) NOT NULL,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "favoritos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tipo" varchar(16) NOT NULL,
	"referencia_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receita_ingredientes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"receita_id" uuid NOT NULL,
	"alimento_id" uuid NOT NULL,
	"gramas" integer DEFAULT 100 NOT NULL,
	"medida_caseira" varchar(80),
	"ordem" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "receitas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"modo_preparo" text,
	"porcoes" integer DEFAULT 1 NOT NULL,
	"favorito" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alimentos" ALTER COLUMN "academia_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "categoria" varchar(60);--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "fonte" varchar(60);--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "fibra_g" numeric(7, 1) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "porcao_gramas" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "medida_caseira" varchar(80);--> statement-breakpoint
ALTER TABLE "alimentos" ADD COLUMN "medida_caseira_gramas" integer;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD COLUMN "gramas" integer;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD COLUMN "medida_caseira" varchar(80);--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD COLUMN "substitutos" jsonb;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD COLUMN "ordem" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "modelos" ADD COLUMN "proteina_meta_g" integer;--> statement-breakpoint
ALTER TABLE "modelos" ADD COLUMN "carbo_meta_g" integer;--> statement-breakpoint
ALTER TABLE "modelos" ADD COLUMN "gordura_meta_g" integer;--> statement-breakpoint
ALTER TABLE "modelos" ADD COLUMN "fibra_meta_g" integer;--> statement-breakpoint
ALTER TABLE "modelos" ADD COLUMN "favorito" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD COLUMN "proteina_meta_g" integer;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD COLUMN "carbo_meta_g" integer;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD COLUMN "gordura_meta_g" integer;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD COLUMN "fibra_meta_g" integer;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD COLUMN "gramas" integer;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD COLUMN "medida_caseira" varchar(80);--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD COLUMN "substitutos" jsonb;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD COLUMN "ordem" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "treinos" ADD COLUMN "ativo" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "treinos" ADD COLUMN "fase" varchar(60);--> statement-breakpoint
ALTER TABLE "treinos" ADD COLUMN "dia_semana" varchar(30);--> statement-breakpoint
ALTER TABLE "calculos_energeticos" ADD CONSTRAINT "calculos_energeticos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculos_energeticos" ADD CONSTRAINT "calculos_energeticos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculos_energeticos" ADD CONSTRAINT "calculos_energeticos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calculos_energeticos" ADD CONSTRAINT "calculos_energeticos_avaliacao_id_avaliacoes_fisicas_id_fk" FOREIGN KEY ("avaliacao_id") REFERENCES "public"."avaliacoes_fisicas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favoritos" ADD CONSTRAINT "favoritos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "favoritos" ADD CONSTRAINT "favoritos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receita_ingredientes" ADD CONSTRAINT "receita_ingredientes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receita_ingredientes" ADD CONSTRAINT "receita_ingredientes_receita_id_receitas_id_fk" FOREIGN KEY ("receita_id") REFERENCES "public"."receitas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receita_ingredientes" ADD CONSTRAINT "receita_ingredientes_alimento_id_alimentos_id_fk" FOREIGN KEY ("alimento_id") REFERENCES "public"."alimentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receitas" ADD CONSTRAINT "receitas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receitas" ADD CONSTRAINT "receitas_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calculos_academia_idx" ON "calculos_energeticos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "calculos_cliente_idx" ON "calculos_energeticos" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "favoritos_user_tipo_ref_key" ON "favoritos" USING btree ("user_id","tipo","referencia_id");--> statement-breakpoint
CREATE INDEX "favoritos_academia_idx" ON "favoritos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "favoritos_user_idx" ON "favoritos" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "receita_ing_academia_idx" ON "receita_ingredientes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "receita_ing_receita_idx" ON "receita_ingredientes" USING btree ("receita_id");--> statement-breakpoint
CREATE UNIQUE INDEX "receitas_academia_titulo_key" ON "receitas" USING btree ("academia_id","titulo");--> statement-breakpoint
CREATE INDEX "receitas_academia_idx" ON "receitas" USING btree ("academia_id");--> statement-breakpoint
-- Fase B: ativo unico por aluno/cliente nos dados existentes
-- (mantem o mais recente ativo, inativa os demais; nada e apagado).
UPDATE "treinos" t SET "ativo" = false
WHERE t."ativo" = true AND EXISTS (
  SELECT 1 FROM "treinos" t2
  WHERE t2."academia_id" = t."academia_id" AND t2."aluno_id" = t."aluno_id"
    AND (t2."created_at" > t."created_at"
      OR (t2."created_at" = t."created_at" AND t2."id" > t."id"))
);--> statement-breakpoint
UPDATE "planos_alimentares" p SET "ativo" = false
WHERE p."ativo" = true AND EXISTS (
  SELECT 1 FROM "planos_alimentares" p2
  WHERE p2."academia_id" = p."academia_id" AND p2."cliente_id" = p."cliente_id"
    AND p2."ativo" = true
    AND (p2."created_at" > p."created_at"
      OR (p2."created_at" = p."created_at" AND p2."id" > p."id"))
);--> statement-breakpoint
-- Fase B: seed da base brasileira de alimentos (global, academia_id NULL;
-- valores de referencia tipo TACO por 100 g). Idempotente por nome+fonte.
INSERT INTO "alimentos"
  ("academia_id", "nome", "categoria", "fonte", "porcao", "porcao_gramas",
   "kcal", "proteina_g", "carbo_g", "gordura_g", "fibra_g",
   "medida_caseira", "medida_caseira_gramas")
SELECT v."academia_id"::uuid, v."nome", v."categoria", v."fonte", v."porcao",
  v."porcao_gramas"::integer, v."kcal"::numeric, v."proteina_g"::numeric,
  v."carbo_g"::numeric, v."gordura_g"::numeric, v."fibra_g"::numeric,
  v."medida_caseira", v."medida_caseira_gramas"::integer FROM (VALUES
(NULL, 'Arroz branco cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 128, 2.5, 28.1, 0.2, 1.6, '1 colher de servir', 45),
(NULL, 'Arroz integral cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 124, 2.6, 25.8, 1.0, 2.7, '1 colher de servir', 45),
(NULL, 'Aveia em flocos', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 394, 13.9, 66.6, 8.5, 9.1, '1 colher de sopa', 15),
(NULL, 'Pão francês', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 300, 8.0, 58.6, 3.1, 2.3, '1 unidade', 50),
(NULL, 'Pão de forma integral', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 253, 9.4, 49.9, 3.7, 6.9, '1 fatia', 25),
(NULL, 'Pão de forma branco', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 253, 8.0, 49.9, 3.7, 2.5, '1 fatia', 25),
(NULL, 'Macarrão cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 158, 5.8, 30.9, 0.9, 1.8, '1 pegador', 80),
(NULL, 'Macarrão integral cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 124, 5.3, 26.5, 0.5, 3.0, '1 pegador', 80),
(NULL, 'Cuscuz de milho cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 113, 2.2, 25.3, 0.7, 2.1, '1 fatia média', 80),
(NULL, 'Tapioca (goma hidratada)', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 240, 0.1, 59.7, 0.0, 0.0, '1 unidade média', 60),
(NULL, 'Granola', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 471, 10.4, 65.8, 18.5, 7.0, '1 colher de sopa', 20),
(NULL, 'Farinha de mandioca', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 365, 1.6, 89.2, 0.3, 6.5, '1 colher de sopa', 16),
(NULL, 'Quinoa cozida', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 120, 4.4, 21.3, 1.9, 2.8, '1 colher de servir', 45),
(NULL, 'Milho verde cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 98, 3.2, 17.1, 2.4, 4.6, '1 espiga média', 100),
(NULL, 'Bolo de cenoura', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 349, 4.6, 56.9, 11.3, 1.5, '1 fatia', 60),
(NULL, 'Biscoito água e sal', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 432, 10.1, 68.7, 14.4, 2.5, '1 unidade', 7),
(NULL, 'Feijão carioca cozido', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 76, 4.8, 13.6, 0.5, 8.5, '1 concha média', 86),
(NULL, 'Feijão preto cozido', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 77, 4.5, 14.0, 0.5, 8.4, '1 concha média', 86),
(NULL, 'Lentilha cozida', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 93, 6.3, 16.3, 0.5, 7.9, '1 concha média', 90),
(NULL, 'Grão-de-bico cozido', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 164, 9.0, 27.4, 2.6, 7.6, '1 concha média', 90),
(NULL, 'Soja cozida', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 141, 12.9, 11.1, 6.2, 4.2, '1 concha média', 90),
(NULL, 'Ervilha cozida', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 81, 5.4, 14.5, 0.4, 5.7, '1 colher de servir', 45),
(NULL, 'Amendoim torrado', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 606, 27.2, 18.7, 49.7, 7.8, '1 colher de sopa', 20),
(NULL, 'Pasta de amendoim integral', 'Leguminosas', 'Base brasileira (ref. TACO)', '100 g', 100, 588, 25.0, 20.0, 50.0, 6.0, '1 colher de sopa', 16),
(NULL, 'Peito de frango grelhado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 159, 32.0, 0.0, 2.5, 0.0, '1 filé médio', 120),
(NULL, 'Coxa de frango assada sem pele', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 215, 26.2, 0.0, 11.6, 0.0, '1 unidade', 100),
(NULL, 'Carne bovina patinho grelhado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 219, 35.9, 0.0, 7.3, 0.0, '1 bife médio', 100),
(NULL, 'Carne moída bovina refogada', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 212, 26.7, 0.0, 11.0, 0.0, '1 colher de servir', 60),
(NULL, 'Filé mignon grelhado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 220, 32.8, 0.0, 8.8, 0.0, '1 medalhão', 120),
(NULL, 'Lombo suíno assado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 210, 35.7, 0.0, 6.4, 0.0, '1 fatia grossa', 100),
(NULL, 'Tilápia grelhada', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 128, 26.2, 0.0, 2.7, 0.0, '1 filé médio', 120),
(NULL, 'Salmão grelhado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 208, 20.4, 0.0, 13.4, 0.0, '1 posta média', 120),
(NULL, 'Atum em lata (água)', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 116, 25.5, 0.0, 1.0, 0.0, '1 lata drenada', 120),
(NULL, 'Sardinha em lata (óleo)', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 208, 24.6, 0.0, 11.4, 0.0, '1 unidade', 33),
(NULL, 'Camarão cozido', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 99, 24.0, 0.2, 0.3, 0.0, '1 porção', 100),
(NULL, 'Ovo de galinha cozido', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 146, 13.3, 0.6, 9.5, 0.0, '1 unidade', 50),
(NULL, 'Clara de ovo cozida', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 52, 10.9, 0.7, 0.2, 0.0, '1 clara', 33),
(NULL, 'Presunto cozido', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 129, 14.5, 2.2, 6.6, 0.0, '1 fatia', 15),
(NULL, 'Peito de peru fatiado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 104, 17.0, 3.0, 2.0, 0.0, '1 fatia', 15),
(NULL, 'Whey protein (pó)', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 400, 80.0, 8.0, 4.0, 0.0, '1 scoop', 30),
(NULL, 'Leite integral', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 61, 3.2, 4.8, 3.3, 0.0, '1 copo', 200),
(NULL, 'Leite desnatado', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 35, 3.4, 5.0, 0.1, 0.0, '1 copo', 200),
(NULL, 'Iogurte natural integral', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 51, 4.1, 1.9, 3.0, 0.0, '1 pote', 170),
(NULL, 'Iogurte grego zero', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 59, 10.0, 3.6, 0.4, 0.0, '1 pote', 100),
(NULL, 'Queijo minas frescal', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 264, 17.4, 3.2, 20.2, 0.0, '1 fatia média', 30),
(NULL, 'Queijo muçarela', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 330, 22.6, 3.0, 25.2, 0.0, '1 fatia', 20),
(NULL, 'Queijo cottage', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 98, 11.1, 3.4, 4.3, 0.0, '1 colher de sopa', 30),
(NULL, 'Requeijão cremoso', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 257, 9.6, 2.4, 23.4, 0.0, '1 colher de sopa', 30),
(NULL, 'Ricota fresca', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 140, 12.6, 3.8, 8.1, 0.0, '1 fatia média', 35),
(NULL, 'Manteiga', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 726, 0.4, 0.1, 81.6, 0.0, '1 colher de chá', 10),
(NULL, 'Batata inglesa cozida', 'Raízes', 'Base brasileira (ref. TACO)', '100 g', 100, 52, 1.2, 11.9, 0.1, 1.3, '1 unidade média', 140),
(NULL, 'Batata-doce cozida', 'Raízes', 'Base brasileira (ref. TACO)', '100 g', 100, 77, 0.6, 18.4, 0.1, 2.2, '1 unidade média', 150),
(NULL, 'Mandioca cozida', 'Raízes', 'Base brasileira (ref. TACO)', '100 g', 100, 125, 0.6, 30.1, 0.3, 1.6, '1 pedaço médio', 100),
(NULL, 'Inhame cozido', 'Raízes', 'Base brasileira (ref. TACO)', '100 g', 100, 97, 1.5, 23.2, 0.2, 1.7, '1 pedaço médio', 100),
(NULL, 'Abóbora cabotiá cozida', 'Raízes', 'Base brasileira (ref. TACO)', '100 g', 100, 48, 1.4, 10.8, 0.7, 2.5, '1 pedaço médio', 100),
(NULL, 'Alface', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 11, 1.3, 1.7, 0.2, 1.8, '1 folha', 10),
(NULL, 'Tomate', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 15, 1.1, 3.1, 0.2, 1.2, '1 unidade média', 100),
(NULL, 'Cenoura crua', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 34, 1.3, 7.7, 0.2, 3.2, '1 unidade média', 80),
(NULL, 'Brócolis cozido', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 25, 2.1, 4.4, 0.5, 3.4, '1 ramo médio', 60),
(NULL, 'Couve-flor cozida', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 23, 1.8, 4.0, 0.5, 2.4, '1 ramo médio', 60),
(NULL, 'Couve manteiga refogada', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 49, 2.9, 4.3, 2.8, 3.1, '1 colher de servir', 45),
(NULL, 'Espinafre cozido', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 23, 2.9, 3.6, 0.4, 2.4, '1 colher de servir', 45),
(NULL, 'Abobrinha cozida', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 15, 1.1, 3.0, 0.2, 1.0, '1 colher de servir', 45),
(NULL, 'Pepino', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 10, 0.9, 2.0, 0.1, 0.5, '1 unidade média', 100),
(NULL, 'Beterraba cozida', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 32, 1.3, 7.2, 0.1, 2.8, '1 unidade média', 80),
(NULL, 'Vagem cozida', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 25, 1.8, 5.6, 0.2, 2.9, '1 colher de servir', 45),
(NULL, 'Cebola', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 39, 1.7, 8.9, 0.1, 2.2, '1 unidade média', 70),
(NULL, 'Alho', 'Hortaliças', 'Base brasileira (ref. TACO)', '100 g', 100, 113, 7.0, 23.9, 0.2, 4.3, '1 dente', 5),
(NULL, 'Banana prata', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 98, 1.3, 26.0, 0.1, 2.0, '1 unidade média', 70),
(NULL, 'Maçã', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 56, 0.3, 15.2, 0.0, 1.3, '1 unidade média', 130),
(NULL, 'Laranja', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 37, 1.0, 8.9, 0.1, 0.8, '1 unidade média', 180),
(NULL, 'Mamão papaia', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 40, 0.5, 10.4, 0.1, 1.0, '1 metade', 150),
(NULL, 'Manga', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 72, 0.9, 19.4, 0.2, 1.6, '1 unidade média', 200),
(NULL, 'Abacaxi', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 48, 0.9, 12.3, 0.1, 1.0, '1 fatia média', 75),
(NULL, 'Morango', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 30, 0.9, 6.8, 0.3, 1.7, '1 unidade', 12),
(NULL, 'Uva', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 53, 0.7, 13.6, 0.2, 0.9, '1 cacho pequeno', 100),
(NULL, 'Melancia', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 33, 0.9, 8.1, 0.0, 0.1, '1 fatia média', 200),
(NULL, 'Abacate', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 96, 1.2, 6.0, 8.4, 6.3, '1 metade', 100),
(NULL, 'Limão', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 32, 0.9, 11.1, 0.1, 1.2, '1 unidade', 60),
(NULL, 'Pera', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 61, 0.3, 14.0, 0.1, 3.0, '1 unidade média', 130),
(NULL, 'Kiwi', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 51, 1.3, 11.5, 0.6, 2.7, '1 unidade', 75),
(NULL, 'Açaí (polpa, sem xarope)', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 58, 0.8, 6.2, 3.9, 2.6, '1 tigela', 200),
(NULL, 'Uva-passa', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 299, 3.1, 79.2, 0.5, 3.7, '1 colher de sopa', 18),
(NULL, 'Tâmara seca', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 282, 2.5, 75.0, 0.4, 8.0, '1 unidade', 8),
(NULL, 'Castanha-do-pará', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 643, 14.5, 15.1, 63.5, 7.9, '1 unidade', 5),
(NULL, 'Castanha-de-caju torrada', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 570, 18.5, 29.1, 46.3, 3.7, '1 colher de sopa', 15),
(NULL, 'Nozes', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 620, 14.0, 18.4, 59.5, 7.2, '1 unidade', 5),
(NULL, 'Amêndoas', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 581, 21.2, 21.6, 49.9, 12.5, '1 colher de sopa', 15),
(NULL, 'Chia (semente)', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 486, 16.5, 42.1, 30.7, 34.4, '1 colher de sopa', 12),
(NULL, 'Linhaça (semente)', 'Oleaginosas', 'Base brasileira (ref. TACO)', '100 g', 100, 495, 14.1, 43.3, 32.3, 33.5, '1 colher de sopa', 10),
(NULL, 'Azeite de oliva', 'Gorduras', 'Base brasileira (ref. TACO)', '100 g', 100, 884, 0.0, 0.0, 100.0, 0.0, '1 colher de sopa', 13),
(NULL, 'Óleo de coco', 'Gorduras', 'Base brasileira (ref. TACO)', '100 g', 100, 862, 0.0, 0.0, 100.0, 0.0, '1 colher de sopa', 13),
(NULL, 'Maionese', 'Gorduras', 'Base brasileira (ref. TACO)', '100 g', 100, 702, 0.9, 1.9, 77.0, 0.0, '1 colher de sopa', 12),
(NULL, 'Café sem açúcar', 'Bebidas', 'Base brasileira (ref. TACO)', '100 g', 100, 2, 0.1, 0.3, 0.0, 0.0, '1 xícara', 200),
(NULL, 'Suco de laranja natural', 'Bebidas', 'Base brasileira (ref. TACO)', '100 g', 100, 45, 0.7, 10.4, 0.2, 0.2, '1 copo', 200),
(NULL, 'Água de coco', 'Bebidas', 'Base brasileira (ref. TACO)', '100 g', 100, 22, 0.0, 5.3, 0.0, 0.0, '1 copo', 200),
(NULL, 'Mel', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 309, 0.4, 84.0, 0.0, 0.0, '1 colher de sopa', 21),
(NULL, 'Açúcar refinado', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 387, 0.0, 99.5, 0.0, 0.0, '1 colher de chá', 5),
(NULL, 'Chocolate 70% cacau', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 598, 7.8, 45.9, 42.6, 10.9, '1 quadradinho', 10),
(NULL, 'Doce de leite', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 315, 6.0, 55.0, 6.5, 0.0, '1 colher de sopa', 20),
(NULL, 'Gelatina diet (pronta)', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 10, 1.6, 0.8, 0.0, 0.0, '1 pote', 100),
(NULL, 'Barra de proteína', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 400, 33.0, 40.0, 11.0, 5.0, '1 unidade', 60),
(NULL, 'Creme de ricota light', 'Laticínios', 'Base brasileira (ref. TACO)', '100 g', 100, 110, 8.0, 4.0, 6.5, 0.0, '1 colher de sopa', 30),
(NULL, 'Tofu', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 76, 8.0, 1.9, 4.8, 0.3, '1 fatia grossa', 80),
(NULL, 'Hambúrguer bovino grelhado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 250, 26.0, 0.0, 15.0, 0.0, '1 unidade', 100),
(NULL, 'Frango desfiado', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 150, 30.0, 0.0, 3.0, 0.0, '1 colher de servir', 60),
(NULL, 'Carne seca dessalgada cozida', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 256, 41.0, 0.0, 9.0, 0.0, '1 porção', 80),
(NULL, 'Bacalhau dessalgado cozido', 'Proteínas', 'Base brasileira (ref. TACO)', '100 g', 100, 105, 22.0, 0.0, 1.5, 0.0, '1 posta média', 120),
(NULL, 'Arroz 7 grãos cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 130, 3.0, 26.0, 1.2, 3.0, '1 colher de servir', 45),
(NULL, 'Cuscuz marroquino cozido', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 112, 3.8, 23.2, 0.2, 1.4, '1 colher de servir', 45),
(NULL, 'Wrap / tortilla de trigo', 'Cereais', 'Base brasileira (ref. TACO)', '100 g', 100, 310, 8.0, 52.0, 7.0, 3.0, '1 unidade', 40),
(NULL, 'Pizza muçarela (fatia)', 'Outros', 'Base brasileira (ref. TACO)', '100 g', 100, 266, 11.0, 33.0, 10.0, 2.3, '1 fatia', 100),
(NULL, 'Salada de frutas', 'Frutas', 'Base brasileira (ref. TACO)', '100 g', 100, 60, 0.8, 15.0, 0.2, 1.8, '1 tigela', 200),
(NULL, 'Vitamina de banana com leite', 'Bebidas', 'Base brasileira (ref. TACO)', '100 g', 100, 80, 3.0, 13.0, 1.8, 1.2, '1 copo', 250)
) AS v("academia_id", "nome", "categoria", "fonte", "porcao", "porcao_gramas",
       "kcal", "proteina_g", "carbo_g", "gordura_g", "fibra_g",
       "medida_caseira", "medida_caseira_gramas")
WHERE NOT EXISTS (
  SELECT 1 FROM "alimentos" a
  WHERE a."academia_id" IS NULL AND a."nome" = v."nome" AND a."fonte" = v."fonte"
);
