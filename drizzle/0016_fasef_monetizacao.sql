ALTER TYPE "public"."notificacao_tipo" ADD VALUE 'LOJA';--> statement-breakpoint
ALTER TYPE "public"."notificacao_tipo" ADD VALUE 'CONTEUDO';--> statement-breakpoint
ALTER TYPE "public"."pedido_status" ADD VALUE 'CONFIRMADO';--> statement-breakpoint
ALTER TYPE "public"."pedido_status" ADD VALUE 'ENTREGUE';--> statement-breakpoint
ALTER TYPE "public"."produto_tipo" ADD VALUE 'SUPLEMENTO';--> statement-breakpoint
CREATE TABLE "conteudo_liberacoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"conteudo_id" uuid NOT NULL,
	"cliente_id" uuid,
	"produto_id" uuid,
	"autor_id" uuid,
	"origem" varchar(20) DEFAULT 'MANUAL' NOT NULL,
	"status" varchar(20) DEFAULT 'LIBERADO' NOT NULL,
	"preco_centavos" integer DEFAULT 0 NOT NULL,
	"validade" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conteudos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"academia_id" uuid NOT NULL,
	"autor_id" uuid,
	"titulo" varchar(200) NOT NULL,
	"descricao" text,
	"tipo" varchar(20) DEFAULT 'TEXTO' NOT NULL,
	"corpo" text,
	"url" text,
	"capa_url" text,
	"preco_centavos" integer DEFAULT 0 NOT NULL,
	"publicado" boolean DEFAULT false NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "quantidade" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "origem" varchar(20) DEFAULT 'LOJA_PUBLICA' NOT NULL;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "observacao" text;--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "categoria" varchar(80);--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "imagem_url" text;--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "estoque" integer;--> statement-breakpoint
ALTER TABLE "produtos" ADD COLUMN "vitrine" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "conteudo_liberacoes" ADD CONSTRAINT "conteudo_liberacoes_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudo_liberacoes" ADD CONSTRAINT "conteudo_liberacoes_conteudo_id_conteudos_id_fk" FOREIGN KEY ("conteudo_id") REFERENCES "public"."conteudos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudo_liberacoes" ADD CONSTRAINT "conteudo_liberacoes_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudo_liberacoes" ADD CONSTRAINT "conteudo_liberacoes_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudo_liberacoes" ADD CONSTRAINT "conteudo_liberacoes_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudos" ADD CONSTRAINT "conteudos_academia_id_academias_id_fk" FOREIGN KEY ("academia_id") REFERENCES "public"."academias"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conteudos" ADD CONSTRAINT "conteudos_autor_id_users_id_fk" FOREIGN KEY ("autor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conteudo_liberacoes_academia_idx" ON "conteudo_liberacoes" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "conteudo_liberacoes_conteudo_idx" ON "conteudo_liberacoes" USING btree ("conteudo_id");--> statement-breakpoint
CREATE INDEX "conteudo_liberacoes_cliente_idx" ON "conteudo_liberacoes" USING btree ("cliente_id");--> statement-breakpoint
CREATE INDEX "conteudo_liberacoes_produto_idx" ON "conteudo_liberacoes" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "conteudo_liberacoes_status_idx" ON "conteudo_liberacoes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "conteudos_academia_idx" ON "conteudos" USING btree ("academia_id");--> statement-breakpoint
CREATE INDEX "conteudos_publicado_idx" ON "conteudos" USING btree ("publicado");