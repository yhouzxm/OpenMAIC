-- Organization labels are editable separately from controlled lifecycle commands.
CREATE TABLE zhiban_account_opening.tenant_name_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants(tenant_id),
  actor_id uuid NOT NULL REFERENCES zhiban_identity.users(user_id),
  previous_name text NOT NULL,
  next_name text NOT NULL,
  revision bigint NOT NULL,
  at bigint NOT NULL
);
REVOKE ALL ON zhiban_account_opening.tenant_name_events FROM PUBLIC;

CREATE FUNCTION zhiban_account_opening.rename_tenant(
  p_tenant uuid,p_actor uuid,p_revision bigint,p_name text,p_request uuid
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE
  target zhiban_identity.tenants%ROWTYPE;
  at_ms bigint;
BEGIN
  IF session_user <> 'zhiban_control_runtime' OR p_name IS NULL OR btrim(p_name) <> p_name
    OR p_name = '' OR octet_length(p_name)>256 OR p_revision IS NULL THEN
    RAISE EXCEPTION 'Organization edit refused' USING ERRCODE='42501';
  END IF;
  SELECT * INTO target FROM zhiban_identity.tenants WHERE tenant_id=p_tenant FOR UPDATE;
  IF NOT FOUND THEN RETURN 'NOT_FOUND'; END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_actor AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization edit refused' USING ERRCODE='42501'; END IF;
  at_ms := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
  PERFORM 1 FROM zhiban_identity.system_admin_grants
    WHERE user_id=p_actor AND revoked_at IS NULL AND valid_from<=at_ms
      AND (valid_until IS NULL OR valid_until>at_ms) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization edit refused' USING ERRCODE='42501'; END IF;
  IF target.repository_revision<>p_revision OR target.status<>'ACTIVE' THEN RETURN 'CONFLICT'; END IF;
  IF target.display_name=p_name THEN RETURN 'UNCHANGED'; END IF;
  UPDATE zhiban_identity.tenants
    SET display_name=p_name,repository_revision=p_revision+1,updated_at=greatest(updated_at,at_ms)
    WHERE tenant_id=p_tenant;
  INSERT INTO zhiban_account_opening.tenant_name_events VALUES
    (p_request,p_tenant,p_actor,target.display_name,p_name,p_revision+1,at_ms);
  RETURN 'APPLIED';
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.rename_tenant(uuid,uuid,bigint,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.rename_tenant(uuid,uuid,bigint,text,uuid) TO zhiban_control_runtime;
