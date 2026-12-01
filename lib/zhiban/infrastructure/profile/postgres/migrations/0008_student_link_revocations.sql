-- Append-only revocation of a reviewed secondary academic identity.
CREATE TABLE zhiban_profile.student_link_revocations (
 tenant_id uuid NOT NULL,
 membership_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 evidence_ref text NOT NULL CHECK (evidence_ref ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$'),
 revoked_at bigint NOT NULL CHECK (revoked_at>0),
 PRIMARY KEY (tenant_id,membership_id),
 FOREIGN KEY (tenant_id,membership_id) REFERENCES zhiban_profile.student_link_members(tenant_id,membership_id),
 FOREIGN KEY (tenant_id,actor_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
ALTER TABLE zhiban_profile.student_link_revocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_profile.student_link_revocations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_profile.student_link_revocations TO zhiban_academic_runtime
 USING (tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK (tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_profile.student_link_revocations FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_profile.student_link_revocations TO zhiban_academic_runtime;
