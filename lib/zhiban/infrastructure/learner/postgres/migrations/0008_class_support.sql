-- Empty until explicitly provisioned by school. No grant writer in the application.
CREATE TABLE zhiban_learner.advisor_scope(
 tenant_id uuid NOT NULL,id uuid NOT NULL,actor uuid NOT NULL,role_grant uuid NOT NULL,
 job text NOT NULL CHECK(job IN ('HEAD','STAFF')), approval text NOT NULL CHECK(length(trim(approval))>0),
 class_id uuid NOT NULL,class_revision bigint NOT NULL,member_row uuid NOT NULL,member_revision bigint NOT NULL,
 enrollment_id uuid NOT NULL,enrollment_revision bigint NOT NULL,
 starts bigint NOT NULL,expires bigint NOT NULL CHECK(expires>starts),revoked_at bigint,
 scores boolean NOT NULL DEFAULT false,support boolean NOT NULL DEFAULT false,
 outreach boolean NOT NULL DEFAULT false,assist boolean NOT NULL DEFAULT false,
 lock_only boolean NOT NULL DEFAULT false CHECK(NOT lock_only),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,class_id) REFERENCES zhiban_academic.classes(tenant_id,id),
 FOREIGN KEY(tenant_id,member_row) REFERENCES zhiban_academic.class_members(tenant_id,id),
 FOREIGN KEY(tenant_id,enrollment_id) REFERENCES zhiban_academic.enrollments(tenant_id,id)
);
CREATE UNIQUE INDEX advisor_one ON zhiban_learner.advisor_scope(tenant_id,actor,enrollment_id) WHERE revoked_at IS NULL;
CREATE INDEX advisor_student ON zhiban_learner.advisor_scope(tenant_id,enrollment_id) WHERE revoked_at IS NULL;
CREATE TABLE zhiban_learner.advisor_log(
 tenant_id uuid NOT NULL,actor uuid NOT NULL,id uuid NOT NULL,scope_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('READ','DENIED','ASSIST','REMIND','CONTACT','FOLLOW','RECOVER','ACK','DONE')),
 at_ms bigint NOT NULL,seq int NOT NULL CHECK(seq>=0),
 PRIMARY KEY(tenant_id,id)
);
CREATE UNIQUE INDEX advisor_sequence ON zhiban_learner.advisor_log(tenant_id,scope_id,seq) WHERE seq>0;
ALTER TABLE zhiban_learner.advisor_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.advisor_scope FORCE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.advisor_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.advisor_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.advisor_scope TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY tenant_scope ON zhiban_learner.advisor_log TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.advisor_scope,zhiban_learner.advisor_log FROM PUBLIC;
GRANT SELECT,UPDATE(lock_only) ON zhiban_learner.advisor_scope TO zhiban_academic_runtime;
GRANT SELECT,INSERT ON zhiban_learner.advisor_log TO zhiban_academic_runtime;
