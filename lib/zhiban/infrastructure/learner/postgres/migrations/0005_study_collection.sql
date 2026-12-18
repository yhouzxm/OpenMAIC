-- References and explicit editorial decisions only. No grade or identity writes.
CREATE TABLE zhiban_learner.collection (
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, id uuid NOT NULL,
 owner_id uuid NOT NULL, enrollment_id uuid, enrolled_at bigint,
 kind text NOT NULL CHECK(kind IN ('NOTE','WORK','PRIOR','UNIT','ENGLISH','MAP','MICRO')),
 state text NOT NULL CHECK(state IN ('PRIVATE','DRAFT','LIVE','SUBMITTED','REVIEWED','ACCEPTED','RETURNED','REMOVED')),
 revision integer NOT NULL CHECK(revision>0), anchor text NOT NULL, data jsonb NOT NULL, changed_at bigint NOT NULL,
 PRIMARY KEY(tenant_id,offering_id,id),
 FOREIGN KEY(tenant_id,owner_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id),
 FOREIGN KEY(tenant_id,enrollment_id,offering_id,owner_id) REFERENCES zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id),
 CHECK((kind IN ('NOTE','WORK','PRIOR'))=(enrollment_id IS NOT NULL AND enrolled_at IS NOT NULL))
);
CREATE TABLE zhiban_learner.collection_events (
 tenant_id uuid NOT NULL, offering_id uuid NOT NULL, id uuid NOT NULL, revision integer NOT NULL,
 actor_id uuid NOT NULL, command_key text NOT NULL, intent text NOT NULL, action text NOT NULL, created_at bigint NOT NULL,
 PRIMARY KEY(tenant_id,offering_id,id,revision), UNIQUE(tenant_id,actor_id,command_key),
 FOREIGN KEY(tenant_id,offering_id,id) REFERENCES zhiban_learner.collection(tenant_id,offering_id,id)
);
ALTER TABLE zhiban_learner.collection ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.collection FORCE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.collection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_learner.collection_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_learner.collection TO zhiban_academic_runtime USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY tenant_scope ON zhiban_learner.collection_events TO zhiban_academic_runtime USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_learner.collection,zhiban_learner.collection_events FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_learner.collection,zhiban_learner.collection_events TO zhiban_academic_runtime;
GRANT UPDATE(state,revision,anchor,data,changed_at) ON zhiban_learner.collection TO zhiban_academic_runtime;
