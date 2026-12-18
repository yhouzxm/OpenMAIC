-- Keep private notes out of the opt-in teaching queue. A correction is tied to
-- one wrong practice response and one enrollment, never a formal quiz answer.
ALTER TABLE zhiban_learner.collection
  DROP CONSTRAINT collection_kind_check,
  DROP CONSTRAINT collection_check,
  ADD CONSTRAINT collection_kind_check CHECK(kind IN ('NOTE','WORK','PRIOR','UNIT','ENGLISH','MAP','MICRO','CORRECTION')),
  ADD CONSTRAINT collection_check CHECK((kind IN ('NOTE','WORK','PRIOR','CORRECTION'))=(enrollment_id IS NOT NULL AND enrolled_at IS NOT NULL));
CREATE UNIQUE INDEX one_current_correction ON zhiban_learner.collection
 (tenant_id,offering_id,owner_id,enrollment_id,enrolled_at,(data->>'attemptKey'))
 WHERE kind='CORRECTION' AND state<>'REMOVED';
