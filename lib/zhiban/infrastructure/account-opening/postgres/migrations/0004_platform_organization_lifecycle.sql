CREATE TABLE zhiban_account_opening.tenant_lifecycle_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants(tenant_id),
  actor_id uuid NOT NULL REFERENCES zhiban_identity.users(user_id),
  action text NOT NULL CHECK (action IN ('TENANT_CREATED','TENANT_DISABLED','TENANT_RESTORED')),
  revision bigint NOT NULL,
  at bigint NOT NULL,
  UNIQUE (tenant_id,id)
);
REVOKE ALL ON zhiban_account_opening.tenant_lifecycle_events FROM PUBLIC;
-- The two creation paths have distinct provenance. Existing signed records retain
-- their original foreign key and deferred consistency checks.
ALTER TABLE zhiban_identity.identity_tenant_onboarding
  ALTER COLUMN created_command_id DROP NOT NULL,
  DROP CONSTRAINT identity_tenant_onboarding_created_command_id_check,
  ADD CHECK (created_command_id IS NULL OR zhiban_identity.is_uuid_v7(created_command_id)),
  ADD COLUMN direct_creation_event_id uuid UNIQUE,
  ADD FOREIGN KEY (tenant_id,direct_creation_event_id)
    REFERENCES zhiban_account_opening.tenant_lifecycle_events(tenant_id,id) ON DELETE RESTRICT,
  ADD CONSTRAINT tenant_creation_has_one_source
    CHECK ((created_command_id IS NULL) <> (direct_creation_event_id IS NULL));

DROP TRIGGER identity_tenant_onboarding_consistency ON zhiban_identity.identity_tenant_onboarding;
CREATE CONSTRAINT TRIGGER identity_tenant_onboarding_consistency
  AFTER INSERT OR UPDATE ON zhiban_identity.identity_tenant_onboarding
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.created_command_id IS NOT NULL OR NEW.repository_revision = 2)
  EXECUTE FUNCTION zhiban_identity.identity_membership_composition_consistency();

CREATE FUNCTION zhiban_account_opening.guard_direct_creation_source() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.direct_creation_event_id IS DISTINCT FROM OLD.direct_creation_event_id THEN
    RAISE EXCEPTION 'Organization creation evidence is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.guard_direct_creation_source() FROM PUBLIC;
CREATE TRIGGER tenant_direct_creation_source_guard
  BEFORE UPDATE ON zhiban_identity.identity_tenant_onboarding
  FOR EACH ROW EXECUTE FUNCTION zhiban_account_opening.guard_direct_creation_source();

CREATE FUNCTION zhiban_account_opening.direct_tenant_lifecycle(
  p_actor uuid, p_action text, p_tenant uuid, p_revision bigint,
  p_code text, p_name text, p_request uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  target zhiban_identity.tenants%ROWTYPE;
  at_ms bigint;
  event_name text;
BEGIN
  IF session_user <> 'zhiban_control_runtime' OR p_tenant IS NULL OR p_request IS NULL
     OR p_action IS NULL OR p_action NOT IN ('TENANT_CREATE','TENANT_DISABLE','TENANT_RESTORE')
  THEN RAISE EXCEPTION 'Organization operation refused' USING ERRCODE='42501'; END IF;
  IF p_action='TENANT_CREATE' THEN
    IF p_revision IS NOT NULL OR p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_-]{0,63}$'
       OR p_name IS NULL OR btrim(p_name)<>p_name OR p_name='' OR octet_length(p_name)>256
    THEN RAISE EXCEPTION 'Invalid organization' USING ERRCODE='22023'; END IF;
  ELSE
    IF p_revision IS NULL OR p_code IS NOT NULL OR p_name IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid organization' USING ERRCODE='22023'; END IF;
    SELECT * INTO target FROM zhiban_identity.tenants WHERE tenant_id=p_tenant FOR UPDATE;
    IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
    IF target.repository_revision<>p_revision OR
       target.status<>(CASE WHEN p_action='TENANT_DISABLE' THEN 'ACTIVE' ELSE 'DISABLED' END)
    THEN RETURN 'CONFLICT'; END IF;
    IF p_action='TENANT_RESTORE' THEN
      PERFORM zhiban_identity.identity_tenant_restore_guard(p_tenant,p_actor);
    END IF;
  END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_actor AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization operation refused' USING ERRCODE='42501'; END IF;
  at_ms := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
  PERFORM 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_actor AND revoked_at IS NULL
    AND valid_from<=at_ms AND (valid_until IS NULL OR valid_until>at_ms) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization operation refused' USING ERRCODE='42501'; END IF;
  IF p_action='TENANT_CREATE' THEN
    INSERT INTO zhiban_identity.tenants(tenant_id,code,display_name,status,created_at,updated_at)
      VALUES(p_tenant,p_code,p_name,'ACTIVE',at_ms,at_ms)
      ON CONFLICT (code) DO NOTHING;
    IF NOT FOUND THEN RETURN 'DUPLICATE_CODE'; END IF;
    event_name := 'TENANT_CREATED';
  ELSE
    at_ms := greatest(at_ms,target.updated_at);
    UPDATE zhiban_identity.tenants SET
      status=CASE WHEN p_action='TENANT_DISABLE' THEN 'DISABLED' ELSE 'ACTIVE' END,
      disabled_reason=CASE WHEN p_action='TENANT_DISABLE' THEN 'ADMIN_REQUEST' ELSE NULL END,
      disabled_at=CASE WHEN p_action='TENANT_DISABLE' THEN at_ms ELSE NULL END,
      updated_at=at_ms,repository_revision=repository_revision+1 WHERE tenant_id=p_tenant;
    event_name := CASE WHEN p_action='TENANT_DISABLE' THEN 'TENANT_DISABLED' ELSE 'TENANT_RESTORED' END;
  END IF;

  -- Keep direct operations in a separate audit table. Existing Identity audit
  -- policies allow the control runtime to append signed lifecycle events only.
  INSERT INTO zhiban_account_opening.tenant_lifecycle_events
    VALUES(p_request,p_tenant,p_actor,event_name,coalesce(p_revision,0)+1,at_ms);
  IF p_action='TENANT_CREATE' THEN
    INSERT INTO zhiban_identity.identity_tenant_onboarding
      (tenant_id,repository_revision,direct_creation_event_id) VALUES(p_tenant,1,p_request);
  END IF;
  RETURN 'APPLIED';
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.direct_tenant_lifecycle(uuid,text,uuid,bigint,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.direct_tenant_lifecycle(uuid,text,uuid,bigint,text,text,uuid) TO zhiban_control_runtime;
