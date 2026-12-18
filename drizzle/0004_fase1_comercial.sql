CREATE TYPE "public"."carrinho_status" AS ENUM('INICIADO', 'ABANDONADO', 'CONVERTIDO', 'RECUPERADO');--> statement-breakpoint
CREATE TYPE "public"."cupom_tipo" AS ENUM('PERCENTUAL', 'FIXO');--> statement-breakpoint
CREATE TYPE "public"."pedido_status" AS ENUM('PENDENTE', 'PAGO', 'RECUSADO', 'EXPIRADO', 'CANCELADO');--> statement-breakpoint
CREATE TYPE "public"."produto_status" AS ENUM('ATIVO', 'RASCUNHO', 'INATIVO');--> statement-breakpoint
CREATE TYPE "public"."produto_tipo" AS ENUM('PLANO', 'EVENTO', 'AVULSO');--> statement-breakpoint
CREATE TABLE "carrinhos_abandonados" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"produto_id" uuid,
	"pedido_id" uuid,
	"nome" varchar(255),
	"email" varchar(255),
	"telefone" varchar(32),
	"valor_centavos" integer,
	"status" "carrinho_status" DEFAULT 'INICIADO' NOT NULL,
	"ultimo_passo" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"codigo" varchar(64) NOT NULL,
	"tipo" "cupom_tipo" NOT NULL,
	"valor" integer NOT NULL,
	"validade" date,
	"limite_usos" integer,
	"usos" integer DEFAULT 0 NOT NULL,
	"produto_id" uuid,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"preco_id" uuid,
	"cupom_id" uuid,
	"aluno_id" uuid,
	"comprador_nome" varchar(255) NOT NULL,
	"comprador_email" varchar(255) NOT NULL,
	"comprador_telefone" varchar(32),
	"status" "pedido_status" DEFAULT 'PENDENTE' NOT NULL,
	"metodo" "assinatura_metodo",
	"valor_bruto_centavos" integer NOT NULL,
	"desconto_centavos" integer DEFAULT 0 NOT NULL,
	"valor_centavos" integer NOT NULL,
	"referencia_externa" varchar(128) NOT NULL,
	"mp_payment_id" varchar(64),
	"mp_preapproval_id" varchar(64),
	"vigencia_inicio" date,
	"vigencia_fim" date,
	"pago_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "precos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"valor_centavos" integer NOT NULL,
	"parcelas_max" integer DEFAULT 1 NOT NULL,
	"recorrente" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "produtos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"nome" varchar(255) NOT NULL,
	"descricao" text,
	"tipo" "produto_tipo" DEFAULT 'PLANO' NOT NULL,
	"status" "produto_status" DEFAULT 'RASCUNHO' NOT NULL,
	"duracao_dias" integer DEFAULT 30 NOT NULL,
	"vagas" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "carrinhos_abandonados" ADD CONSTRAINT "carrinhos_abandonados_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carrinhos_abandonados" ADD CONSTRAINT "carrinhos_abandonados_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carrinhos_abandonados" ADD CONSTRAINT "carrinhos_abandonados_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cupons" ADD CONSTRAINT "cupons_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_preco_id_precos_id_fk" FOREIGN KEY ("preco_id") REFERENCES "public"."precos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_cupom_id_cupons_id_fk" FOREIGN KEY ("cupom_id") REFERENCES "public"."cupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_aluno_id_users_id_fk" FOREIGN KEY ("aluno_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "precos" ADD CONSTRAINT "precos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "precos" ADD CONSTRAINT "precos_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "carrinhos_academia_idx" ON "carrinhos_abandonados" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "carrinhos_status_idx" ON "carrinhos_abandonados" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "cupons_academia_codigo_key" ON "cupons" USING btree ("academia_id","codigo");--> statement-breakpoint
CREATE INDEX "cupons_academia_idx" ON "cupons" USING btree ("academia_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_referencia_externa_key" ON "pedidos" USING btree ("referencia_externa");--> statement-breakpoint
CREATE INDEX "pedidos_academia_idx" ON "pedidos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "pedidos_status_idx" ON "pedidos" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pedidos_aluno_idx" ON "pedidos" USING btree ("aluno_id");--> statement-breakpoint
CREATE INDEX "precos_produto_idx" ON "precos" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "precos_academia_idx" ON "precos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "produtos_academia_idx" ON "produtos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "produtos_status_idx" ON "produtos" USING btree ("status");