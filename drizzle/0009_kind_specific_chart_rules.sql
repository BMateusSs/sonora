ALTER TABLE "chart_set" ADD COLUMN "position_limits" jsonb DEFAULT '{"artist":50,"album":50,"track":50}'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "chart_set" SET "position_limits" = jsonb_build_object(
  'artist', "max_positions",
  'album', "max_positions",
  'track', "max_positions"
);--> statement-breakpoint
UPDATE "chart_set"
SET "certification_thresholds" = jsonb_build_object(
  'album', "certification_thresholds",
  'track', "certification_thresholds"
)
WHERE "certification_thresholds" ? 'gold';--> statement-breakpoint
ALTER TABLE "chart_set" ALTER COLUMN "certification_thresholds" SET DEFAULT '{"album":{"gold":500000,"platinum":1000000,"diamond":10000000},"track":{"gold":500000,"platinum":1000000,"diamond":10000000}}'::jsonb;
