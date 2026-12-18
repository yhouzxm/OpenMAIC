-- Ordinary teaching only. No tutor transcripts, research responses, scores or answer copies.
CREATE TABLE zhiban_learner.activity_support (
 tenant_id uuid NOT NULL, id uuid NOT NULL, offering_id uuid NOT NULL,
 membership_id uuid NOT NULL, enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL,
 activity_id uuid NOT NULL, activity_version integer NOT NULL,
 difficulty text CHECK(difficulty IN ('KNOWLEDGE','TIME','METHOD','TOOLS','REQUIREMENTS','TEAM','RESOURCES','OTHER')),
 state text NOT NULL CHECK(state IN ('PENDING','WAITING','REVIEW','MORE','CLOSED')),
 revision integer NOT NULL CHECK(revision>0), updated_at bigint NOT NULL,
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
   REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id),
 FOREIGN KEY(tenant_id,activity_id,activity_version,offering_id)
   REFERENCES zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id)
);
CREATE UNIQUE INDEX support_open ON zhiban_learner.activity_support
 (tenant_id,enrollment_id,enrolled_at,activity_id,activity_version) WHERE state<>'CLOSED';
CREATE INDEX support_teacher ON zhiban_learner.activity_support(tenant_id,offering_id,id);
CREATE INDEX support_student ON zhiban_learner.activity_support(tenant_id,membership_id,id);
CREATE TABLE zhiban_learner.support_steps (
 tenant_id uuid NOT NULL, request_id uuid NOT NULL, revision integer NOT NULL,
 actor_id uuid NOT NULL, actor_role text NOT NULL CHECK(actor_role IN ('TEACHER','STUDENT')),
 happened_at bigint NOT NULL, action text NOT NULL CHECK(action IN
 ('SEND','REPLY','RECEIVED','ADOPTED','RESOLVED','MORE','REVIEW','CLOSE')),
 message text CHECK(length(message) BETWEEN 1 AND 800),
 strategy text, strategy_version integer, next_step text CHECK(length(next_step) BETWEEN 1 AND 400),
 evidence jsonb NOT NULL,
 PRIMARY KEY(tenant_id,request_id,revision),
 FOREIGN KEY(tenant_id,request_id) REFERENCES zhiban_learner.activity_support(tenant_id,id),
 CHECK ((action='REPLY')=(strategy IS NOT NULL AND strategy_version IS NOT NULL AND next_step IS NOT NULL))
);
ALTER TABLE zhiban_learner.activity_support ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.activity_support FORCE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.support_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.support_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.activity_support TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY tenant_scope ON zhiban_learner.support_steps TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.activity_support,zhiban_learner.support_steps FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE(state,revision,updated_at) ON zhiban_learner.activity_support TO zhiban_academic_runtime;
GRANT SELECT,INSERT ON zhiban_learner.support_steps TO zhiban_academic_runtime;
