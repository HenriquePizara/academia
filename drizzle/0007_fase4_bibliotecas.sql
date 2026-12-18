CREATE TYPE "public"."modelo_tipo" AS ENUM('TREINO', 'DIETA', 'CARDIO');--> statement-breakpoint
CREATE TABLE "curso_aulas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"curso_id" uuid NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"url" text NOT NULL,
	"duracao_min" integer,
	"ordem" integer DEFAULT 0 NOT NULL,
	"publicado" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cursos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"capa_url" text,
	"publicado" boolean DEFAULT false NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "desafio_participantes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"desafio_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"progresso" numeric(10, 2) DEFAULT '0' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "desafios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"grupo_id" uuid,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"inicio" date,
	"fim" date,
	"meta_descricao" varchar(160),
	"meta_valor" numeric(10, 2),
	"unidade" varchar(32),
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grupo_membros" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"grupo_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "grupos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"nome" varchar(160) NOT NULL,
	"descricao" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modelo_refeicao_alimentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"refeicao_id" uuid NOT NULL,
	"alimento_id" uuid NOT NULL,
	"quantidade" numeric(6, 2) DEFAULT '1' NOT NULL,
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modelo_refeicoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"modelo_id" uuid NOT NULL,
	"nome" varchar(120) NOT NULL,
	"horario" varchar(5),
	"ordem" integer DEFAULT 0 NOT NULL,
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modelo_treino_exercicios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"modelo_id" uuid NOT NULL,
	"exercicio_id" uuid NOT NULL,
	"series" integer DEFAULT 3 NOT NULL,
	"repeticoes" varchar(32),
	"carga" numeric(8, 2),
	"descanso_segundos" integer,
	"ordem" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "modelos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"tipo" "modelo_tipo" NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"objetivo" varchar(160),
	"modalidade" varchar(80),
	"frequencia_semana" integer,
	"duracao_min" integer,
	"intensidade" varchar(80),
	"kcal_meta" integer,
	"observacoes" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tecnicas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"nome" varchar(160) NOT NULL,
	"descricao" text,
	"video_url" text,
	"grupo_muscular" varchar(40),
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "curso_aulas" ADD CONSTRAINT "curso_aulas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curso_aulas" ADD CONSTRAINT "curso_aulas_curso_id_cursos_id_fk" FOREIGN KEY ("curso_id") REFERENCES "public"."cursos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cursos" ADD CONSTRAINT "cursos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cursos" ADD CONSTRAINT "cursos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafio_participantes" ADD CONSTRAINT "desafio_participantes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafio_participantes" ADD CONSTRAINT "desafio_participantes_desafio_id_desafios_id_fk" FOREIGN KEY ("desafio_id") REFERENCES "public"."desafios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafio_participantes" ADD CONSTRAINT "desafio_participantes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafios" ADD CONSTRAINT "desafios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafios" ADD CONSTRAINT "desafios_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desafios" ADD CONSTRAINT "desafios_grupo_id_grupos_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupo_membros" ADD CONSTRAINT "grupo_membros_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupo_membros" ADD CONSTRAINT "grupo_membros_grupo_id_grupos_id_fk" FOREIGN KEY ("grupo_id") REFERENCES "public"."grupos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupo_membros" ADD CONSTRAINT "grupo_membros_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD CONSTRAINT "modelo_refeicao_alimentos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD CONSTRAINT "modelo_refeicao_alimentos_refeicao_id_modelo_refeicoes_id_fk" FOREIGN KEY ("refeicao_id") REFERENCES "public"."modelo_refeicoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_refeicao_alimentos" ADD CONSTRAINT "modelo_refeicao_alimentos_alimento_id_alimentos_id_fk" FOREIGN KEY ("alimento_id") REFERENCES "public"."alimentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_refeicoes" ADD CONSTRAINT "modelo_refeicoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_refeicoes" ADD CONSTRAINT "modelo_refeicoes_modelo_id_modelos_id_fk" FOREIGN KEY ("modelo_id") REFERENCES "public"."modelos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_treino_exercicios" ADD CONSTRAINT "modelo_treino_exercicios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_treino_exercicios" ADD CONSTRAINT "modelo_treino_exercicios_modelo_id_modelos_id_fk" FOREIGN KEY ("modelo_id") REFERENCES "public"."modelos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelo_treino_exercicios" ADD CONSTRAINT "modelo_treino_exercicios_exercicio_id_exercicios_id_fk" FOREIGN KEY ("exercicio_id") REFERENCES "public"."exercicios"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos" ADD CONSTRAINT "modelos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos" ADD CONSTRAINT "modelos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tecnicas" ADD CONSTRAINT "tecnicas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tecnicas" ADD CONSTRAINT "tecnicas_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "curso_aulas_academia_idx" ON "curso_aulas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "curso_aulas_curso_idx" ON "curso_aulas" USING btree ("curso_id");--> statement-breakpoint
CREATE INDEX "cursos_academia_idx" ON "cursos" USING btree ("academia_id");--> statement-breakpoint
CREATE UNIQUE INDEX "desafio_part_desafio_cliente_key" ON "desafio_participantes" USING btree ("desafio_id","cliente_id");--> statement-breakpoint
CREATE INDEX "desafio_part_academia_idx" ON "desafio_participantes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "desafio_part_cliente_idx" ON "desafio_participantes" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "desafios_academia_idx" ON "desafios" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "desafios_grupo_idx" ON "desafios" USING btree ("grupo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grupo_membros_grupo_cliente_key" ON "grupo_membros" USING btree ("grupo_id","cliente_id");--> statement-breakpoint
CREATE INDEX "grupo_membros_academia_idx" ON "grupo_membros" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "grupo_membros_cliente_idx" ON "grupo_membros" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grupos_academia_nome_key" ON "grupos" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "grupos_academia_idx" ON "grupos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "modelo_ref_alim_academia_idx" ON "modelo_refeicao_alimentos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "modelo_ref_alim_refeicao_idx" ON "modelo_refeicao_alimentos" USING btree ("refeicao_id");--> statement-breakpoint
CREATE INDEX "modelo_refeicoes_academia_idx" ON "modelo_refeicoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "modelo_refeicoes_modelo_idx" ON "modelo_refeicoes" USING btree ("modelo_id");--> statement-breakpoint
CREATE INDEX "modelo_treino_ex_academia_idx" ON "modelo_treino_exercicios" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "modelo_treino_ex_modelo_idx" ON "modelo_treino_exercicios" USING btree ("modelo_id");--> statement-breakpoint
CREATE INDEX "modelos_academia_idx" ON "modelos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "modelos_tipo_idx" ON "modelos" USING btree ("tipo");--> statement-breakpoint
CREATE UNIQUE INDEX "tecnicas_academia_nome_key" ON "tecnicas" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "tecnicas_academia_idx" ON "tecnicas" USING btree ("academia_id");