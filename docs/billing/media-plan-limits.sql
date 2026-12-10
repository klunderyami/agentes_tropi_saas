-- Reproducible plan configuration; already applied as data update in production.
-- This configures quotas only; it does not authorize provider calls.
UPDATE public.subscription_plans
SET limits = limits || jsonb_build_object(
 'max_generated_images_per_month', CASE key WHEN 'basico' THEN 5 WHEN 'profesional' THEN 25 ELSE 75 END,
 'max_generated_videos_per_month', 0,
 'proposed_video_quota', CASE key WHEN 'basico' THEN 0 WHEN 'profesional' THEN 2 ELSE 5 END,
 'max_video_seconds', 0
)
WHERE key IN ('basico','profesional','empresarial');
