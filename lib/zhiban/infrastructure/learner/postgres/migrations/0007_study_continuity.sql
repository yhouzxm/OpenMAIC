-- Personal pointers, not evidence of attendance, mastery or submission.
CREATE TABLE zhiban_learner.study_marker(
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, membership_id uuid NOT NULL,
 enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL, kind text NOT NULL,
 target uuid NOT NULL, version text NOT NULL, revision uuid NOT NULL,
 position integer, step text, starts_at bigint, minutes integer,
 CHECK(kind IN ('READ','outline','classrooms','pbl','flow','remediation','ACTIVITY')),
 CHECK(position BETWEEN 1 AND 100000 AND (kind='READ' OR position IS NULL)),
 CHECK(step IN ('PREPARE','READ','TRY','CHECK','DONE')),
 CHECK((starts_at IS NULL)=(minutes IS NULL) AND minutes BETWEEN 1 AND 720),
 PRIMARY KEY(tenant_id,membership_id,enrollment_id,enrolled_at,kind,target),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
 REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id)
);
-- No free text, message payloads, research linkage, answer or grade columns.
CREATE TABLE zhiban_learner.entry_feedback(
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, membership_id uuid NOT NULL,
 enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL, category text NOT NULL,
 id uuid NOT NULL, seq integer NOT NULL, event text NOT NULL, actor uuid NOT NULL, at_ms bigint NOT NULL,
 PRIMARY KEY(tenant_id,id,seq),
 CHECK(category IN ('FIND','DRAFT','RETURN','ACCESS','EXTENSION','MAKEUP','ALTERNATIVE')),
 CHECK(event IN ('REQUEST','LOCATE','RESUME','RETRY','REFER','CONTACT','CLOSED','REOPEN','WITHDRAW')),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
 REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id)
);
CREATE INDEX entry_feedback_lookup ON zhiban_learner.entry_feedback(tenant_id,offering_id,enrollment_id,id,seq DESC);
ALTER TABLE zhiban_learner.study_marker ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.study_marker FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.study_marker TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
ALTER TABLE zhiban_learner.entry_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.entry_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.entry_feedback TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.study_marker,zhiban_learner.entry_feedback FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_learner.study_marker,zhiban_learner.entry_feedback TO zhiban_academic_runtime;
GRANT UPDATE(version,revision,position,step,starts_at,minutes) ON zhiban_learner.study_marker TO zhiban_academic_runtime;
