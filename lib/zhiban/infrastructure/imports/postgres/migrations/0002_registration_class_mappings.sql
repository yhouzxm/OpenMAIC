CREATE TABLE zhiban_imports.registration_class_mappings (
  tenant_id uuid NOT NULL,
  center_code text NOT NULL CHECK (center_code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
  admission_term text NOT NULL CHECK (length(admission_term) BETWEEN 1 AND 120),
  source_class_name text NOT NULL CHECK (length(source_class_name) BETWEEN 1 AND 120),
  class_id uuid NOT NULL,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_by uuid NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (tenant_id, center_code, admission_term, source_class_name),
  FOREIGN KEY (tenant_id, class_id) REFERENCES zhiban_academic.classes(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, updated_by) REFERENCES zhiban_identity.memberships(tenant_id, membership_id)
);
CREATE INDEX registration_class_mapping_target ON zhiban_imports.registration_class_mappings(tenant_id, class_id);
ALTER TABLE zhiban_imports.registration_class_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_imports.registration_class_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_imports.registration_class_mappings TO zhiban_academic_runtime
  USING (tenant_id=zhiban_identity.current_tenant_id())
  WITH CHECK (tenant_id=zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_imports.registration_class_mappings FROM PUBLIC;
GRANT SELECT, INSERT ON zhiban_imports.registration_class_mappings TO zhiban_academic_runtime;
GRANT UPDATE(class_id, revision, updated_by, updated_at) ON zhiban_imports.registration_class_mappings TO zhiban_academic_runtime;
