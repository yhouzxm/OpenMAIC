-- Each request has exactly one subject. Keep the original coursework foreign key
-- and enrollment policy. Context subjects are checked against the published
-- curriculum and live bridge/dispatch under lock, independently of private EMA.
ALTER TABLE zhiban_learner.activity_support
  ALTER COLUMN activity_id DROP NOT NULL,
  ADD COLUMN context_id uuid,
  ADD COLUMN context_source text,
  ADD COLUMN context_title text,
  ADD CONSTRAINT support_one_subject CHECK (
    (activity_id IS NOT NULL AND context_id IS NULL AND context_source IS NULL AND context_title IS NULL)
    OR (activity_id IS NULL AND context_id IS NOT NULL AND activity_version > 0
      AND context_source IS NOT NULL AND context_source IN ('LECTURE','INTERACTIVE','CLASSROOM')
      AND context_title IS NOT NULL AND length(context_title) BETWEEN 1 AND 512)
  );
CREATE UNIQUE INDEX support_context_open ON zhiban_learner.activity_support
  (tenant_id,enrollment_id,enrolled_at,context_source,context_id,activity_version)
  WHERE context_id IS NOT NULL AND state<>'CLOSED';
