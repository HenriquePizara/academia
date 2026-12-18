CREATE TYPE "public"."cliente_etapa" AS ENUM('PRE_CADASTRO', 'AGUARDANDO', 'EM_ATENDIMENTO', 'EM_ACOMPANHAMENTO', 'INATIVO');--> statement-breakpoint
CREATE TYPE "public"."cliente_sexo" AS ENUM('MASCULINO', 'FEMININO', 'OUTRO', 'NAO_INFORMADO');--> statement-breakpoint
CREATE TYPE "public"."entrega_tipo" AS ENUM('ANAMNESE', 'TREINO', 'DIETA', 'AVALIACAO', 'FEEDBACK');--> statement-breakpoint
CREATE TABLE "cliente_entregas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"tipo" "entrega_tipo" NOT NULL,
	"concluida" boolean DEFAULT false NOT NULL,
	"concluida_em" timestamp with time zone,
	"prazo" date,
	"responsavel_id" uuid,
	"observacoes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cliente_etiquetas" (
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"etiqueta_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"user_id" uuid,
	"personal_id" uuid,
	"nome" varchar(255) NOT NULL,
	"email" varchar(255),
	"telefone" varchar(32),
	"data_nascimento" date,
	"sexo" "cliente_sexo" DEFAULT 'NAO_INFORMADO' NOT NULL,
	"altura_cm" integer,
	"foto_url" text,
	"observacoes" text,
	"etapa" "cliente_etapa" DEFAULT 'PRE_CADASTRO' NOT NULL,
	"etapa_responsavel_id" uuid,
	"etapa_prazo" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "etiquetas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(80) NOT NULL,
	"cor" varchar(16),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cliente_entregas" ADD CONSTRAINT "cliente_entregas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_entregas" ADD CONSTRAINT "cliente_entregas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_entregas" ADD CONSTRAINT "cliente_entregas_responsavel_id_users_id_fk" FOREIGN KEY ("responsavel_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_etiquetas" ADD CONSTRAINT "cliente_etiquetas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_etiquetas" ADD CONSTRAINT "cliente_etiquetas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cliente_etiquetas" ADD CONSTRAINT "cliente_etiquetas_etiqueta_id_etiquetas_id_fk" FOREIGN KEY ("etiqueta_id") REFERENCES "public"."etiquetas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_personal_id_users_id_fk" FOREIGN KEY ("personal_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clientes" ADD CONSTRAINT "clientes_etapa_responsavel_id_users_id_fk" FOREIGN KEY ("etapa_responsavel_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "etiquetas" ADD CONSTRAINT "etiquetas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cliente_entregas_cliente_tipo_key" ON "cliente_entregas" USING btree ("cliente_id","tipo");--> statement-breakpoint
CREATE INDEX "cliente_entregas_academia_idx" ON "cliente_entregas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "cliente_entregas_cliente_idx" ON "cliente_entregas" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cliente_etiquetas_cliente_etiqueta_key" ON "cliente_etiquetas" USING btree ("cliente_id","etiqueta_id");--> statement-breakpoint
CREATE INDEX "cliente_etiquetas_academia_idx" ON "cliente_etiquetas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "cliente_etiquetas_etiqueta_idx" ON "cliente_etiquetas" USING btree ("etiqueta_id");--> statement-breakpoint
CREATE UNIQUE INDEX "clientes_academia_email_key" ON "clientes" USING btree ("academia_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "clientes_user_id_key" ON "clientes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "clientes_academia_idx" ON "clientes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "clientes_personal_idx" ON "clientes" USING btree ("personal_id");--> statement-breakpoint
CREATE INDEX "clientes_etapa_idx" ON "clientes" USING btree ("etapa");--> statement-breakpoint
CREATE INDEX "clientes_nascimento_idx" ON "clientes" USING btree ("data_nascimento");--> statement-breakpoint
CREATE UNIQUE INDEX "etiquetas_academia_nome_key" ON "etiquetas" USING btree ("academia_id","nome");--> statement-breakpoint
CREATE INDEX "etiquetas_academia_idx" ON "etiquetas" USING btree ("academia_id");