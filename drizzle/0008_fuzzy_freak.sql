ALTER TABLE "chart_set" ADD COLUMN IF NOT EXISTS "ranking_tie_breaker" text DEFAULT 'oldest-scrobble' NOT NULL;--> statement-breakpoint
ALTER TABLE "chart_set" ADD COLUMN IF NOT EXISTS "sales_weights" jsonb DEFAULT '{"album":{"plays":1000,"points":800},"track":{"plays":10000,"points":1500}}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chart_set" ADD COLUMN IF NOT EXISTS "certification_thresholds" jsonb DEFAULT '{"gold":500000,"platinum":1000000,"diamond":10000000}'::jsonb NOT NULL;
