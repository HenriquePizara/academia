ALTER TYPE "public"."notificacao_tipo" ADD VALUE 'ADESAO';--> statement-breakpoint
CREATE TABLE "meta_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"meta_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"data" date NOT NULL,
	"feito" boolean DEFAULT true NOT NULL,
	"valor" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "metas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"titulo" varchar(160) NOT NULL,
	"descricao" text,
	"tipo" varchar(20) DEFAULT 'HABITO' NOT NULL,
	"alvo" numeric(10, 2),
	"unidade" varchar(30),
	"ativo" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diario_registros" ADD COLUMN "refeicao_feita" boolean;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD COLUMN "treino_feito" boolean;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD COLUMN "peso_kg" numeric(6, 2);--> statement-breakpoint
ALTER TABLE "diario_registros" ADD COLUMN "foto_url" text;--> statement-breakpoint
ALTER TABLE "diario_registros" ADD COLUMN "registrado_em" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "notas_cliente" ADD COLUMN "visivel_aluno" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "meta_checks" ADD CONSTRAINT "meta_checks_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meta_checks" ADD CONSTRAINT "meta_checks_meta_id_metas_id_fk" FOREIGN KEY ("meta_id") REFERENCES "public"."metas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meta_checks" ADD CONSTRAINT "meta_checks_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meta_checks" ADD CONSTRAINT "meta_checks_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metas" ADD CONSTRAINT "metas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metas" ADD CONSTRAINT "metas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metas" ADD CONSTRAINT "metas_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "meta_checks_meta_data_key" ON "meta_checks" USING btree ("meta_id","data");--> statement-breakpoint
CREATE INDEX "meta_checks_academia_idx" ON "meta_checks" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "meta_checks_cliente_idx" ON "meta_checks" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "meta_checks_meta_idx" ON "meta_checks" USING btree ("meta_id");--> statement-breakpoint
CREATE INDEX "metas_academia_idx" ON "metas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "metas_cliente_idx" ON "metas" USING btree ("cliente_id");