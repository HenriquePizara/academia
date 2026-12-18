CREATE TYPE "public"."arquivo_tipo" AS ENUM('FOTO', 'EXAME');--> statement-breakpoint
CREATE TABLE "alimentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(160) NOT NULL,
	"porcao" varchar(80) DEFAULT '100 g' NOT NULL,
	"kcal" numeric(8, 1) DEFAULT '0' NOT NULL,
	"proteina_g" numeric(7, 1) DEFAULT '0' NOT NULL,
	"carbo_g" numeric(7, 1) DEFAULT '0' NOT NULL,
	"gordura_g" numeric(7, 1) DEFAULT '0' NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "avaliacoes_fisicas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" date NOT NULL,
	"peso_kg" numeric(6, 2),
	"altura_cm" integer,
	"gordura_pct" numeric(5, 2),
	"massa_muscular_kg" numeric(6, 2),
	"cintura_cm" numeric(6, 1),
	"quadril_cm" numeric(6, 1),
	"peito_cm" numeric(6, 1),
	"braco_cm" numeric(6, 1),
	"coxa_cm" numeric(6, 1),
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "cliente_arquivos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tipo" "arquivo_tipo" NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"url" text NOT NULL,
	"data" date,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "diario_registros" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" date NOT NULL,
	"humor" integer,
	"sono_horas" numeric(4, 1),
	"agua_ml" integer,
	"texto" text
);
--> statement-breakpoint
CREATE TABLE "feedbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"autor_tipo" varchar(16) DEFAULT 'treinador' NOT NULL,
	"nota" integer,
	"texto" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notas_cliente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"titulo" varchar(160),
	"texto" text NOT NULL,
	"fixada" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planos_alimentares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"objetivo" varchar(160),
	"kcal_meta" integer,
	"inicio" date,
	"fim" date,
	"ativo" boolean DEFAULT true NOT NULL,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "planos_cardio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"modalidade" varchar(80) NOT NULL,
	"frequencia_semana" integer,
	"duracao_min" integer,
	"intensidade" varchar(80),
	"inicio" date,
	"fim" date,
	"ativo" boolean DEFAULT true NOT NULL,
	"observacoes" text
);
--> statement-breakpoint
CREATE TABLE "refeicao_alimentos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"refeicao_id" uuid NOT NULL,
	"alimento_id" uuid NOT NULL,
	"quantidade" numeric(6, 2) DEFAULT '1' NOT NULL,
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refeicoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"plano_id" uuid NOT NULL,
	"nome" varchar(120) NOT NULL,
	"horario" varchar(5),
	"ordem" integer DEFAULT 0 NOT NULL,
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alimentos" ADD CONSTRAINT "alimentos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avaliacoes_fisicas" ADD CONSTRAINT "avaliacoes_fisicas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avaliacoes_fisicas" ADD CONSTRAINT "avaliacoes_fisicas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "avaliacoes_fisicas" ADD CONSTRAINT "avaliacoes_fisicas_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_arquivos" ADD CONSTRAINT "cliente_arquivos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_arquivos" ADD CONSTRAINT "cliente_arquivos_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_arquivos" ADD CONSTRAINT "cliente_arquivos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD CONSTRAINT "diario_registros_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD CONSTRAINT "diario_registros_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD CONSTRAINT "diario_registros_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_cliente" ADD CONSTRAINT "notas_cliente_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_cliente" ADD CONSTRAINT "notas_cliente_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas_cliente" ADD CONSTRAINT "notas_cliente_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD CONSTRAINT "planos_alimentares_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD CONSTRAINT "planos_alimentares_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_alimentares" ADD CONSTRAINT "planos_alimentares_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_cardio" ADD CONSTRAINT "planos_cardio_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_cardio" ADD CONSTRAINT "planos_cardio_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planos_cardio" ADD CONSTRAINT "planos_cardio_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD CONSTRAINT "refeicao_alimentos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD CONSTRAINT "refeicao_alimentos_refeicao_id_refeicoes_id_fk" FOREIGN KEY ("refeicao_id") REFERENCES "public"."refeicoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refeicao_alimentos" ADD CONSTRAINT "refeicao_alimentos_alimento_id_alimentos_id_fk" FOREIGN KEY ("alimento_id") REFERENCES "public"."alimentos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refeicoes" ADD CONSTRAINT "refeicoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refeicoes" ADD CONSTRAINT "refeicoes_plano_id_planos_alimentares_id_fk" FOREIGN KEY ("plano_id") REFERENCES "public"."planos_alimentares"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alimentos_academia_nome_key" ON "alimentos" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "alimentos_academia_idx" ON "alimentos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "avaliacoes_academia_idx" ON "avaliacoes_fisicas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "avaliacoes_cliente_idx" ON "avaliacoes_fisicas" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "cliente_arquivos_academia_idx" ON "cliente_arquivos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "cliente_arquivos_cliente_idx" ON "cliente_arquivos" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "diario_cliente_data_key" ON "diario_registros" USING btree ("cliente_id","data");--> statement-breakpoint
CREATE INDEX "diario_academia_idx" ON "diario_registros" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "diario_cliente_idx" ON "diario_registros" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "feedbacks_academia_idx" ON "feedbacks" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "feedbacks_cliente_idx" ON "feedbacks" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "notas_academia_idx" ON "notas_cliente" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "notas_cliente_idx" ON "notas_cliente" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "planos_alimentares_academia_idx" ON "planos_alimentares" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "planos_alimentares_cliente_idx" ON "planos_alimentares" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "planos_cardio_academia_idx" ON "planos_cardio" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "planos_cardio_cliente_idx" ON "planos_cardio" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "refeicao_alimentos_academia_idx" ON "refeicao_alimentos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "refeicao_alimentos_refeicao_idx" ON "refeicao_alimentos" USING btree ("refeicao_id");--> statement-breakpoint
CREATE INDEX "refeicoes_academia_idx" ON "refeicoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "refeicoes_plano_idx" ON "refeicoes" USING btree ("plano_id");