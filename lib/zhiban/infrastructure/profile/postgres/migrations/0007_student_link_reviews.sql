-- Reviewed academic-account associations. These records confer no session or role authority.
CREATE TABLE zhiban_profile.student_link_reviews (
 tenant_id uuid NOT NULL,
 command_key text NOT NULL CHECK (command_key ~ '^[A-Za-z0-9_-]{16,80}$'),
 actor_id uuid NOT NULL,
 evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 1 AND 80),
 payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
 created_at bigint NOT NULL CHECK (created_at>0),
 PRIMARY KEY (tenant_id,command_key),
 FOREIGN KEY (tenant_id,actor_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
CREATE TABLE zhiban_profile.student_link_members (
 tenant_id uuid NOT NULL,
 membership_id uuid NOT NULL,
 primary_id uuid NOT NULL,
 command_key text NOT NULL,
 PRIMARY KEY (tenant_id,membership_id),
 FOREIGN KEY (tenant_id,membership_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id),
 FOREIGN KEY (tenant_id,primary_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id),
 FOREIGN KEY (tenant_id,command_key) REFERENCES zhiban_profile.student_link_reviews(tenant_id,command_key)
);
CREATE INDEX student_link_members_primary ON zhiban_profile.student_link_members(tenant_id,primary_id);
ALTER TABLE zhiban_profile.student_link_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_profile.student_link_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE zhiban_profile.student_link_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_profile.student_link_members FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_profile.student_link_reviews TO zhiban_academic_runtime
 USING (tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK (tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY tenant_scope ON zhiban_profile.student_link_members TO zhiban_academic_runtime
 USING (tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK (tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_profile.student_link_reviews,zhiban_profile.student_link_members FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_profile.student_link_reviews,zhiban_profile.student_link_members TO zhiban_academic_runtime;
