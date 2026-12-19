CREATE TABLE "checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"data" date NOT NULL,
	"origem" varchar(20) DEFAULT 'RECEPCAO' NOT NULL,
	"observacao" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "execucao_exercicios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"exercicio_id" uuid NOT NULL,
	"autor_id" uuid,
	"data" date NOT NULL,
	"carga_kg" numeric(8, 2) NOT NULL,
	"repeticoes" integer,
	"series" integer,
	"observacao" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turma_horarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"turma_id" uuid NOT NULL,
	"dia_semana" integer NOT NULL,
	"hora_inicio" varchar(5) NOT NULL,
	"hora_fim" varchar(5),
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turma_matriculas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"turma_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'ATIVA' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turma_presencas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"turma_id" uuid NOT NULL,
	"cliente_id" uuid NOT NULL,
	"autor_id" uuid,
	"data" date NOT NULL,
	"presente" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "turmas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"instrutor_id" uuid,
	"nome" varchar(160) NOT NULL,
	"modalidade" varchar(80),
	"descricao" text,
	"capacidade" integer DEFAULT 20 NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clientes" ADD COLUMN "ranking_optin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkins" ADD CONSTRAINT "checkins_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execucao_exercicios" ADD CONSTRAINT "execucao_exercicios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execucao_exercicios" ADD CONSTRAINT "execucao_exercicios_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execucao_exercicios" ADD CONSTRAINT "execucao_exercicios_exercicio_id_exercicios_id_fk" FOREIGN KEY ("exercicio_id") REFERENCES "public"."exercicios"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execucao_exercicios" ADD CONSTRAINT "execucao_exercicios_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_horarios" ADD CONSTRAINT "turma_horarios_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_horarios" ADD CONSTRAINT "turma_horarios_turma_id_turmas_id_fk" FOREIGN KEY ("turma_id") REFERENCES "public"."turmas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_matriculas" ADD CONSTRAINT "turma_matriculas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_matriculas" ADD CONSTRAINT "turma_matriculas_turma_id_turmas_id_fk" FOREIGN KEY ("turma_id") REFERENCES "public"."turmas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_matriculas" ADD CONSTRAINT "turma_matriculas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_presencas" ADD CONSTRAINT "turma_presencas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_presencas" ADD CONSTRAINT "turma_presencas_turma_id_turmas_id_fk" FOREIGN KEY ("turma_id") REFERENCES "public"."turmas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_presencas" ADD CONSTRAINT "turma_presencas_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turma_presencas" ADD CONSTRAINT "turma_presencas_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turmas" ADD CONSTRAINT "turmas_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turmas" ADD CONSTRAINT "turmas_instrutor_id_users_id_fk" FOREIGN KEY ("instrutor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "checkins_cliente_data_key" ON "checkins" USING btree ("cliente_id","data");--> statement-breakpoint
CREATE INDEX "checkins_academia_idx" ON "checkins" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "checkins_cliente_idx" ON "checkins" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "checkins_data_idx" ON "checkins" USING btree ("data");--> statement-breakpoint
CREATE INDEX "execucao_exercicios_academia_idx" ON "execucao_exercicios" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "execucao_exercicios_cliente_idx" ON "execucao_exercicios" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "execucao_exercicios_cliente_exercicio_idx" ON "execucao_exercicios" USING btree ("cliente_id","exercicio_id");--> statement-breakpoint
CREATE UNIQUE INDEX "turma_horarios_turma_dia_hora_key" ON "turma_horarios" USING btree ("turma_id","dia_semana","hora_inicio");--> statement-breakpoint
CREATE INDEX "turma_horarios_academia_idx" ON "turma_horarios" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "turma_horarios_turma_idx" ON "turma_horarios" USING btree ("turma_id");--> statement-breakpoint
CREATE UNIQUE INDEX "turma_matriculas_turma_cliente_key" ON "turma_matriculas" USING btree ("turma_id","cliente_id");--> statement-breakpoint
CREATE INDEX "turma_matriculas_academia_idx" ON "turma_matriculas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "turma_matriculas_turma_idx" ON "turma_matriculas" USING btree ("turma_id");--> statement-breakpoint
CREATE INDEX "turma_matriculas_cliente_idx" ON "turma_matriculas" USING btree ("cliente_id");--> statement-breakpoint
CREATE UNIQUE INDEX "turma_presencas_turma_cliente_data_key" ON "turma_presencas" USING btree ("turma_id","cliente_id","data");--> statement-breakpoint
CREATE INDEX "turma_presencas_academia_idx" ON "turma_presencas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "turma_presencas_turma_data_idx" ON "turma_presencas" USING btree ("turma_id","data");--> statement-breakpoint
CREATE INDEX "turma_presencas_cliente_idx" ON "turma_presencas" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "turmas_academia_idx" ON "turmas" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "turmas_ativo_idx" ON "turmas" USING btree ("ativo");