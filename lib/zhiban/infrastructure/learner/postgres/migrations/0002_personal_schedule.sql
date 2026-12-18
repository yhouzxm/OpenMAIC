-- Only the current private time slot. No answers, prompts, scores, or copy of official deadlines.
CREATE TABLE zhiban_learner.personal_schedule (
 tenant_id uuid NOT NULL, membership_id uuid NOT NULL, offering_id uuid NOT NULL,
 enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL,
 activity_id uuid NOT NULL, activity_version integer NOT NULL,
 revision uuid NOT NULL, starts_at bigint, minutes integer,
 CHECK ((starts_at IS NULL) = (minutes IS NULL)),
 CHECK (starts_at > 0 AND minutes BETWEEN 1 AND 720),
 PRIMARY KEY(tenant_id,membership_id,enrollment_id,enrolled_at,activity_id),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
   REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id),
 FOREIGN KEY(tenant_id,activity_id,activity_version,offering_id)
   REFERENCES zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id)
);
ALTER TABLE zhiban_learner.personal_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.personal_schedule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.personal_schedule TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.personal_schedule FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE(activity_version,revision,starts_at,minutes)
 ON zhiban_learner.personal_schedule TO zhiban_academic_runtime;
