CREATE TABLE zhiban_imports.class_archives (
  tenant_id uuid NOT NULL,
  class_id uuid NOT NULL,
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (tenant_id, class_id),
  FOREIGN KEY (tenant_id, class_id) REFERENCES zhiban_academic.classes(tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE zhiban_imports.class_archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_imports.class_archives FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON zhiban_imports.class_archives TO zhiban_academic_runtime
  USING (tenant_id = zhiban_identity.current_tenant_id())
  WITH CHECK (tenant_id = zhiban_identity.current_tenant_id());
REVOKE ALL ON zhiban_imports.class_archives FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE(fields, revision) ON zhiban_imports.class_archives TO zhiban_academic_runtime;
