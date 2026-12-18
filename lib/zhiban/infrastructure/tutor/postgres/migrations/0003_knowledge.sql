-- Append-only editorial revisions. No student questions, model history or file bodies.
CREATE TABLE zhiban_tutor.knowledge_revisions(
 tenant_id uuid NOT NULL,offering_id uuid NOT NULL,id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),
 state text NOT NULL CHECK(state IN ('DRAFT','PUBLISHED','WITHDRAWN')),
 question text NOT NULL CHECK(length(question) BETWEEN 1 AND 240),
 explanation text NOT NULL CHECK(length(explanation) BETWEEN 1 AND 3000),
 topic text NOT NULL CHECK(length(topic)<=100),
 pins jsonb NOT NULL CHECK(jsonb_typeof(pins)='array' AND jsonb_array_length(pins) BETWEEN 1 AND 4),
 author_id uuid NOT NULL,created_at bigint NOT NULL,
 command_key text NOT NULL, intent text NOT NULL,
 PRIMARY KEY(tenant_id,offering_id,id,revision), UNIQUE(tenant_id,author_id,command_key),
 FOREIGN KEY(tenant_id,offering_id) REFERENCES zhiban_academic.offerings(tenant_id,id),
 FOREIGN KEY(tenant_id,author_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
REVOKE ALL ON zhiban_tutor.knowledge_revisions FROM PUBLIC;
ALTER TABLE zhiban_tutor.knowledge_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_tutor.knowledge_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON zhiban_tutor.knowledge_revisions TO zhiban_academic_runtime
 USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
GRANT SELECT,INSERT ON zhiban_tutor.knowledge_revisions TO zhiban_academic_runtime;
