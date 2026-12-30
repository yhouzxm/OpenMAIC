-- Private ordinary coursework check-ins. No grade, response text or research linkage.
CREATE TABLE zhiban_learner.activity_moments (
 tenant_id uuid NOT NULL, id uuid NOT NULL, offering_id uuid NOT NULL,
 membership_id uuid NOT NULL, enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL,
 activity_id uuid NOT NULL, activity_version integer NOT NULL,
 at_ms bigint NOT NULL, stage text NOT NULL CHECK(stage IN ('START','PRACTICE','SUBMITTED','FEEDBACK','RETRY')),
 work text NOT NULL, token text NOT NULL, decision text NOT NULL CHECK(decision IN ('BEGIN','ANSWER','SKIP')),
 confidence smallint CHECK(confidence BETWEEN 1 AND 5),
 difficulty smallint CHECK(difficulty BETWEEN 1 AND 5),
 mood smallint CHECK(mood BETWEEN 1 AND 5),
 CHECK(num_nonnulls(confidence,difficulty,mood)=CASE WHEN decision='ANSWER' THEN 3 ELSE 0 END),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,token),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
 REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id),
 FOREIGN KEY(tenant_id,activity_id,activity_version,offering_id)
 REFERENCES zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id)
);
CREATE INDEX activity_moment_history ON zhiban_learner.activity_moments
 (tenant_id,enrollment_id,enrolled_at,activity_id,activity_version,at_ms DESC);
ALTER TABLE zhiban_learner.activity_moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.activity_moments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.activity_moments TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.activity_moments FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_learner.activity_moments TO zhiban_academic_runtime;
