CREATE TABLE zhiban_account_opening.institution_admin_accounts (
  login_name text COLLATE "C" PRIMARY KEY CHECK (login_name ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  user_id uuid NOT NULL UNIQUE REFERENCES zhiban_identity.users,
  tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants,
  member_id uuid NOT NULL UNIQUE,
  grant_id uuid NOT NULL UNIQUE,
  actor_id uuid NOT NULL REFERENCES zhiban_identity.users,
  created_at bigint NOT NULL
);
REVOKE ALL ON zhiban_account_opening.institution_admin_accounts FROM PUBLIC;

CREATE POLICY direct_institution_admin_member ON zhiban_identity.memberships
FOR INSERT TO zhiban_identity_owner WITH CHECK (
  session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
  AND status='ACTIVE' AND authorization_version=1 AND repository_revision=1
  AND EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
    WHERE a.member_id=memberships.membership_id AND a.tenant_id=memberships.tenant_id AND a.user_id=memberships.user_id)
);
CREATE POLICY direct_institution_admin_grant ON zhiban_identity.role_grants
FOR INSERT TO zhiban_identity_owner WITH CHECK (
  session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
  AND role_code='TENANT_ADMIN' AND scope_kind='TENANT' AND scope_id IS NULL
  AND grant_ordinal=0 AND revoked_at IS NULL AND valid_until IS NULL
  AND EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
    WHERE a.grant_id=role_grants.grant_id AND a.member_id=membership_id AND a.tenant_id=role_grants.tenant_id)
);

-- Preserve the signed onboarding checks and recognize the new immutable source on insert.
DO $migration$
DECLARE definition text;
  marker text := '   v_tenant:=NEW.tenant_id;' || chr(10) ||
    '   SELECT o.* INTO STRICT v_o FROM zhiban_identity.identity_tenant_onboarding';
BEGIN
  SELECT pg_get_functiondef('zhiban_identity.identity_membership_composition_consistency()'::regprocedure)
    INTO definition;
  IF strpos(definition, marker)=0 THEN RAISE EXCEPTION 'Unexpected Identity onboarding contract'; END IF;
  EXECUTE replace(definition, marker, $branch$   IF TG_OP='INSERT' THEN
     IF TG_TABLE_NAME='memberships' THEN
       IF EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
         WHERE a.tenant_id=NEW.tenant_id AND a.member_id=NEW.membership_id AND a.user_id=NEW.user_id)
       THEN RETURN NULL; END IF;
     ELSE
       IF EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
         WHERE a.tenant_id=NEW.tenant_id AND a.member_id=NEW.membership_id AND a.grant_id=NEW.grant_id)
       THEN RETURN NULL; END IF;
     END IF;
   END IF;
$branch$ || marker);
END
$migration$;

CREATE FUNCTION zhiban_account_opening.create_institution_admin(
  p_tenant uuid,p_actor uuid,p_login text,p_user uuid,p_member uuid,p_grant uuid,
  p_credential uuid,p_verifier text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $body$
DECLARE at_ms bigint := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
BEGIN
  IF session_user<>'zhiban_control_runtime' OR p_login IS NULL
      OR p_login !~ '^[a-z0-9][a-z0-9._-]{0,31}$' THEN
    RAISE EXCEPTION 'Institution administrator creation refused' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM zhiban_identity.tenants WHERE tenant_id=p_tenant AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Institution unavailable' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_actor AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrator unavailable' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_actor AND revoked_at IS NULL
    AND valid_from<=at_ms AND (valid_until IS NULL OR at_ms<valid_until) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Platform administrator required' USING ERRCODE='42501'; END IF;
  PERFORM set_config('app.tenant_id',p_tenant::text,true);

  INSERT INTO zhiban_identity.users(user_id,status,created_at,updated_at)
    VALUES(p_user,'ACTIVE',at_ms,at_ms);
  INSERT INTO zhiban_account_opening.institution_admin_accounts
    VALUES(p_login,p_user,p_tenant,p_member,p_grant,p_actor,at_ms);
  INSERT INTO zhiban_identity.memberships
    (membership_id,tenant_id,user_id,status,authorization_version,created_at,updated_at)
    VALUES(p_member,p_tenant,p_user,'ACTIVE',1,at_ms,at_ms);
  INSERT INTO zhiban_identity.role_grants
    (grant_id,tenant_id,membership_id,grant_ordinal,role_code,scope_kind,created_at,valid_from)
    VALUES(p_grant,p_tenant,p_member,0,'TENANT_ADMIN','TENANT',at_ms,at_ms);
  INSERT INTO zhiban_identity.credential_slots
    (user_id,credential_type,active_credential_id,generation,repository_revision,security_epoch,created_at,updated_at)
    VALUES(p_user,'PASSWORD',p_credential,1,1,1,at_ms,at_ms);
  INSERT INTO zhiban_identity.credentials
    (credential_id,user_id,credential_type,generation,status,slot_revision,verifier_material,created_at,updated_at)
    VALUES(p_credential,p_user,'PASSWORD',1,'ACTIVE',1,p_verifier,at_ms,at_ms);
END
$body$;

CREATE FUNCTION zhiban_account_opening.institution_admin_login(p_login text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $body$
  SELECT user_id FROM zhiban_account_opening.institution_admin_accounts
  WHERE session_user='zhiban_auth_runtime' AND login_name=p_login
$body$;

REVOKE ALL ON FUNCTION zhiban_account_opening.create_institution_admin(uuid,uuid,text,uuid,uuid,uuid,uuid,text),
  zhiban_account_opening.institution_admin_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.create_institution_admin(uuid,uuid,text,uuid,uuid,uuid,uuid,text)
  TO zhiban_control_runtime;
GRANT USAGE ON SCHEMA zhiban_account_opening TO zhiban_auth_runtime;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.institution_admin_login(text) TO zhiban_auth_runtime;
