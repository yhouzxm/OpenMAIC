-- Append-only manifest and import receipts. The snapshot pins published content,
-- never a copy of quiz answers, a private draft, or a learner's work.
CREATE TABLE zhiban_curriculum.teaching_templates(
 tenant_id uuid NOT NULL,id uuid NOT NULL,author_id uuid NOT NULL,source_id uuid NOT NULL,
 publication_no integer NOT NULL CHECK(publication_no>0),scope text NOT NULL CHECK(scope IN('UNIT','CHAPTER','COURSE')),
 selection text NOT NULL,title text NOT NULL CHECK(length(title) BETWEEN 1 AND 180),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='array'),
 created_at bigint NOT NULL, PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,author_id,source_id,fingerprint),
 FOREIGN KEY(tenant_id,source_id) REFERENCES zhiban_academic.offerings(tenant_id,id),
 FOREIGN KEY(tenant_id,author_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
CREATE TABLE zhiban_curriculum.template_imports(
 tenant_id uuid NOT NULL,command_id uuid NOT NULL,author_id uuid NOT NULL,target_id uuid NOT NULL,template_id uuid NOT NULL,
 intent text NOT NULL,receipt jsonb NOT NULL,created_at bigint NOT NULL,PRIMARY KEY(tenant_id,command_id),
 FOREIGN KEY(tenant_id,template_id) REFERENCES zhiban_curriculum.teaching_templates(tenant_id,id),
 FOREIGN KEY(tenant_id,target_id) REFERENCES zhiban_academic.offerings(tenant_id,id),
 FOREIGN KEY(tenant_id,author_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
CREATE INDEX template_import_target ON zhiban_curriculum.template_imports(tenant_id,target_id,author_id,created_at DESC);
-- Content and Academic stay under separate logins. Neither can release a staged
-- draft on its own. Only opaque resource ids cross this visibility barrier.
CREATE TABLE zhiban_curriculum.template_stages(
 tenant_id uuid NOT NULL,resource_id uuid NOT NULL,PRIMARY KEY(tenant_id,resource_id));
CREATE TABLE zhiban_curriculum.template_releases(
 tenant_id uuid NOT NULL,resource_id uuid NOT NULL,command_id uuid NOT NULL,PRIMARY KEY(tenant_id,resource_id),
 FOREIGN KEY(tenant_id,command_id) REFERENCES zhiban_curriculum.template_imports(tenant_id,command_id),
 FOREIGN KEY(tenant_id,resource_id) REFERENCES zhiban_curriculum.template_stages(tenant_id,resource_id));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['teaching_templates','template_imports','template_stages','template_releases'] LOOP
 EXECUTE format('ALTER TABLE zhiban_curriculum.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE zhiban_curriculum.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON zhiban_curriculum.%I FROM PUBLIC',t);
 IF t <> 'template_stages' THEN
  EXECUTE format('CREATE POLICY tenant_scope ON zhiban_curriculum.%I TO zhiban_academic_runtime USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id())',t);
  EXECUTE format('GRANT SELECT,INSERT ON zhiban_curriculum.%I TO zhiban_academic_runtime',t);
 END IF;
END LOOP; END $$;
GRANT USAGE ON SCHEMA zhiban_curriculum TO zhiban_bridge_runtime;
CREATE POLICY stage ON zhiban_curriculum.template_stages TO zhiban_bridge_runtime USING(tenant_id=zhiban_identity.current_tenant_id()) WITH CHECK(tenant_id=zhiban_identity.current_tenant_id());
CREATE POLICY receipt ON zhiban_curriculum.template_releases FOR SELECT TO zhiban_bridge_runtime USING(tenant_id=zhiban_identity.current_tenant_id());
GRANT SELECT,INSERT ON zhiban_curriculum.template_stages TO zhiban_bridge_runtime;
GRANT SELECT(tenant_id,resource_id) ON zhiban_curriculum.template_releases TO zhiban_bridge_runtime;
