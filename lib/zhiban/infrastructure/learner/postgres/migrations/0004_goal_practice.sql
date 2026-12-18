-- Optional practice is separate from graded attempts, completion rules and research.
CREATE TABLE zhiban_learner.goal_links (
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, activity_id uuid NOT NULL,
 activity_version integer NOT NULL, pin text NOT NULL CHECK(pin ~ '^[0-9a-f]{64}$'),
 revision integer NOT NULL CHECK(revision>0), enabled boolean NOT NULL,
 cause text NOT NULL, author_id uuid NOT NULL, created_at bigint NOT NULL,
 PRIMARY KEY(tenant_id,offering_id,activity_id,revision),
 FOREIGN KEY(tenant_id,activity_id,activity_version,offering_id)
 REFERENCES zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id),
 FOREIGN KEY(tenant_id,author_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
CREATE TABLE zhiban_learner.goal_evidence (
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, activity_id uuid NOT NULL,
 link_revision integer NOT NULL, membership_id uuid NOT NULL,
 enrollment_id uuid NOT NULL, enrolled_at bigint NOT NULL,
 revision integer NOT NULL CHECK(revision>0), command_key text NOT NULL, intent text NOT NULL,
 action text NOT NULL, snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 created_at bigint NOT NULL,
 PRIMARY KEY(tenant_id,membership_id,offering_id,activity_id,link_revision,enrollment_id,enrolled_at,revision),
 UNIQUE(tenant_id,membership_id,command_key),
 FOREIGN KEY(tenant_id,offering_id,activity_id,link_revision)
 REFERENCES zhiban_learner.goal_links(tenant_id,offering_id,activity_id,revision),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,membership_id)
 REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id)
);
ALTER TABLE zhiban_learner.goal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.goal_links FORCE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.goal_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.goal_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.goal_links TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY tenant_scope ON zhiban_learner.goal_evidence TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.goal_links,zhiban_learner.goal_evidence FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_learner.goal_links,zhiban_learner.goal_evidence TO zhiban_academic_runtime;
