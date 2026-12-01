CREATE TABLE "tournaments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organizer_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"game" varchar(80) NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	"location" varchar(200) DEFAULT '' NOT NULL,
	"description" varchar(1000) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournaments_name_not_blank" CHECK ("tournaments"."name" ~ '[^[:space:]]'),
	CONSTRAINT "tournaments_game_not_blank" CHECK ("tournaments"."game" ~ '[^[:space:]]'),
	CONSTRAINT "tournaments_date_range" CHECK (isfinite("tournaments"."starts_at") AND isfinite("tournaments"."ends_at") AND "tournaments"."ends_at" > "tournaments"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_organizer_id_users_id_fk" FOREIGN KEY ("organizer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tournaments_starts_at_id_idx" ON "tournaments" USING btree ("starts_at","id");--> statement-breakpoint
CREATE INDEX "tournaments_ends_at_id_idx" ON "tournaments" USING btree ("ends_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "tournaments_organizer_id_idx" ON "tournaments" USING btree ("organizer_id");