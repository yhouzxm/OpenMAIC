-- Distinct resource/dispatch identifiers cannot use the learning activity foreign key.
-- LIKE copies the ratings and decision checks, not the original foreign keys.
CREATE TABLE zhiban_learner.context_moments (
 LIKE zhiban_learner.activity_moments INCLUDING CONSTRAINTS,
 source text NOT NULL CHECK(source IN ('LECTURE','INTERACTIVE','CLASSROOM')),
 CHECK(activity_version>0 AND stage IN ('START','PRACTICE')),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,token),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
 REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id)
);
CREATE INDEX context_moment_history ON zhiban_learner.context_moments
 (tenant_id,enrollment_id,enrolled_at,at_ms DESC,source,activity_id,activity_version);
ALTER TABLE zhiban_learner.context_moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.context_moments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.context_moments TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.context_moments FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_learner.context_moments TO zhiban_academic_runtime;
