-- Existing codes remain readable. New platform creations use one to six digits.
ALTER TABLE zhiban_identity.tenants
  DROP CONSTRAINT tenants_code_check,
  ADD CONSTRAINT tenants_code_check CHECK (code ~ '^([a-z][a-z0-9_-]{0,63}|[0-9]{1,6})$');

ALTER TABLE zhiban_account_opening.tenant_lifecycle_events
  DROP CONSTRAINT tenant_lifecycle_events_action_check,
  ADD CONSTRAINT tenant_lifecycle_events_action_check
    CHECK (action IN ('TENANT_CREATED','TENANT_DISABLED','TENANT_RESTORED','TENANT_ARCHIVED'));

CREATE OR REPLACE FUNCTION zhiban_account_opening.direct_tenant_lifecycle(
  p_actor uuid, p_action text, p_tenant uuid, p_revision bigint,
  p_code text, p_name text, p_request uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  previous_tenant text;
  awaiting_first_admin boolean;
  target zhiban_identity.tenants%ROWTYPE;
  at_ms bigint;
  event_name text;
BEGIN
  IF session_user <> 'zhiban_control_runtime' OR p_tenant IS NULL OR p_request IS NULL
     OR p_action IS NULL OR p_action NOT IN ('TENANT_CREATE','TENANT_DISABLE','TENANT_RESTORE','TENANT_ARCHIVE')
  THEN RAISE EXCEPTION 'Organization operation refused' USING ERRCODE='42501'; END IF;
  IF p_action='TENANT_CREATE' THEN
    IF p_revision IS NOT NULL OR p_code IS NULL OR p_code !~ '^[0-9]{1,6}$'
       OR p_name IS NULL OR btrim(p_name)<>p_name OR p_name='' OR octet_length(p_name)>256
    THEN RAISE EXCEPTION 'Invalid organization' USING ERRCODE='22023'; END IF;
  ELSE
    IF p_revision IS NULL OR p_code IS NOT NULL OR p_name IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid organization' USING ERRCODE='22023'; END IF;
    SELECT * INTO target FROM zhiban_identity.tenants WHERE tenant_id=p_tenant FOR UPDATE;
    IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
    IF target.repository_revision<>p_revision OR target.status='ARCHIVED'
       OR (p_action='TENANT_DISABLE' AND target.status<>'ACTIVE')
       OR (p_action='TENANT_RESTORE' AND target.status<>'DISABLED')
    THEN RETURN 'CONFLICT'; END IF;
    IF p_action='TENANT_RESTORE' THEN
      -- The tenant lock also serializes the first-administrator workflow.
      previous_tenant := current_setting('app.tenant_id',true);
      PERFORM set_config('app.tenant_id',p_tenant::text,true);
      SELECT EXISTS (
        SELECT 1 FROM zhiban_identity.identity_tenant_onboarding
        WHERE tenant_id=p_tenant AND repository_revision=1
      ) AND NOT EXISTS (
        SELECT 1 FROM zhiban_identity.memberships WHERE tenant_id=p_tenant
      ) INTO awaiting_first_admin;
      PERFORM set_config('app.tenant_id',coalesce(previous_tenant,''),true);
      IF NOT awaiting_first_admin THEN
        BEGIN
          PERFORM zhiban_identity.identity_tenant_restore_guard(p_tenant,p_actor);
        EXCEPTION WHEN insufficient_privilege THEN
          RETURN 'RESTORE_NOT_ALLOWED';
        END;
      END IF;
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
      status=CASE p_action WHEN 'TENANT_DISABLE' THEN 'DISABLED'
        WHEN 'TENANT_RESTORE' THEN 'ACTIVE' ELSE 'ARCHIVED' END,
      disabled_reason=CASE p_action WHEN 'TENANT_DISABLE' THEN 'ADMIN_REQUEST'
        WHEN 'TENANT_RESTORE' THEN NULL ELSE target.disabled_reason END,
      disabled_at=CASE p_action WHEN 'TENANT_DISABLE' THEN at_ms
        WHEN 'TENANT_RESTORE' THEN NULL ELSE target.disabled_at END,
      updated_at=at_ms,repository_revision=repository_revision+1 WHERE tenant_id=p_tenant;
    event_name := CASE p_action WHEN 'TENANT_DISABLE' THEN 'TENANT_DISABLED'
      WHEN 'TENANT_RESTORE' THEN 'TENANT_RESTORED' ELSE 'TENANT_ARCHIVED' END;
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
