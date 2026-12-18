-- One immutable payload per lineage. Existing local files stay where they are.
ALTER TABLE zhiban_material.versions
 ADD COLUMN payload_id uuid, ADD COLUMN payload_revision bigint,
 ALTER COLUMN bytes DROP NOT NULL,
 ADD CONSTRAINT payload_origin CHECK(
 (bytes IS NOT NULL AND payload_id IS NULL AND payload_revision IS NULL)
 OR (bytes IS NULL AND payload_id IS NOT NULL AND payload_revision IS NOT NULL AND resource_id<>payload_id)),
 ADD FOREIGN KEY(tenant_id,payload_id,payload_revision) REFERENCES zhiban_material.versions(tenant_id,resource_id,source_revision);
CREATE FUNCTION zhiban_material.check_fixed_payload() RETURNS trigger LANGUAGE plpgsql
 SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.payload_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM zhiban_material.versions v
  WHERE (v.tenant_id,v.resource_id,v.source_revision)=(NEW.tenant_id,NEW.payload_id,NEW.payload_revision)
    AND v.bytes IS NOT NULL AND (v.mime,v.digest,v.name,v.parser,v.scanner_reference,v.extracted_text)=
       (NEW.mime,NEW.digest,NEW.name,NEW.parser,NEW.scanner_reference,NEW.extracted_text)
 ) THEN RAISE EXCEPTION 'Invalid fixed payload' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION zhiban_material.check_fixed_payload() FROM PUBLIC;
CREATE TRIGGER fixed_payload BEFORE INSERT ON zhiban_material.versions FOR EACH ROW EXECUTE FUNCTION zhiban_material.check_fixed_payload();
CREATE VIEW zhiban_material.resolved_versions WITH (security_invoker=true) AS
 SELECT v.tenant_id,v.resource_id,v.source_revision,v.title,v.name,v.mime,coalesce(v.bytes,p.bytes) AS bytes,
 v.digest,v.extracted_text,v.parser,v.scanner_reference,v.created_at
 FROM zhiban_material.versions v LEFT JOIN zhiban_material.versions p
 ON (p.tenant_id,p.resource_id,p.source_revision)=(v.tenant_id,v.payload_id,v.payload_revision);
REVOKE ALL ON zhiban_material.resolved_versions FROM PUBLIC;
GRANT SELECT ON zhiban_material.resolved_versions TO zhiban_academic_runtime;
