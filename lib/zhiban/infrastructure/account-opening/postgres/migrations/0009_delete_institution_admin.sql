ALTER TABLE zhiban_account_opening.institution_admin_accounts
  DROP CONSTRAINT institution_admin_accounts_login_name_check,
  ADD CONSTRAINT institution_admin_accounts_login_name_check
    CHECK (login_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$');

DO $migration$
DECLARE ddl text;
BEGIN
  SELECT pg_get_functiondef('zhiban_account_opening.create_institution_admin(uuid,uuid,text,uuid,uuid,uuid,uuid,text)'::regprocedure) INTO ddl;
  IF strpos(ddl, '^[a-z0-9][a-z0-9._-]{0,31}$')=0 THEN RAISE EXCEPTION 'Unexpected institution login contract'; END IF;
  EXECUTE replace(ddl, '^[a-z0-9][a-z0-9._-]{0,31}$', '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$');

  SELECT pg_get_functiondef('zhiban_account_opening.account_login(text)'::regprocedure) INTO ddl;
  IF strpos(ddl, '=p_login')=0 THEN RAISE EXCEPTION 'Unexpected account resolution contract'; END IF;
  EXECUTE replace(replace(ddl, '=p_login','=lower(p_login)'), 'a.login_name=lower(p_login)', 'a.login_name=p_login');

  SELECT pg_get_functiondef('zhiban_account_opening.reserve_account_login()'::regprocedure) INTO ddl;
  IF strpos(ddl, 'a.login_name=login')=0 THEN RAISE EXCEPTION 'Unexpected account reservation contract'; END IF;
  -- Keep folded names reserved across sources to avoid ambiguity with imported accounts.
  EXECUTE replace(replace(ddl, 'login := NEW.login_name', 'login := lower(NEW.login_name)'),
    'a.login_name=login','lower(a.login_name)=login');
END
$migration$;

CREATE POLICY direct_admin_member_delete ON zhiban_identity.memberships
FOR DELETE TO zhiban_identity_owner USING (
  session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
  AND EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
    WHERE a.tenant_id=memberships.tenant_id AND a.member_id=memberships.membership_id
      AND a.user_id=memberships.user_id)
);
CREATE POLICY direct_admin_grant_delete ON zhiban_identity.role_grants
FOR DELETE TO zhiban_identity_owner USING (
  session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
  AND EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
    WHERE a.tenant_id=role_grants.tenant_id AND a.member_id=role_grants.membership_id)
);

CREATE POLICY direct_admin_audit_cleanup ON zhiban_identity.audit_events
TO zhiban_identity_owner USING (
  session_user='zhiban_control_runtime'
  AND EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a
    WHERE a.tenant_id=zhiban_identity.current_tenant_id()
      AND a.user_id=nullif(current_setting('app.delete_institution_admin',true),'')::uuid
      AND (a.user_id=audit_events.subject_user_id OR a.user_id=audit_events.actor_user_id))
) WITH CHECK (false);

CREATE FUNCTION zhiban_account_opening.delete_institution_admin(p_tenant uuid,p_actor uuid,p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE account zhiban_account_opening.institution_admin_accounts%ROWTYPE;
  at_ms bigint := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
BEGIN
  IF session_user<>'zhiban_control_runtime' OR p_user=p_actor THEN
    RAISE EXCEPTION 'Account deletion refused' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_actor AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account deletion refused' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_actor AND revoked_at IS NULL
    AND valid_from<=at_ms AND (valid_until IS NULL OR at_ms<valid_until) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account deletion refused' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM zhiban_identity.tenants WHERE tenant_id=p_tenant AND status='ACTIVE' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account deletion refused' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_user) THEN
    RAISE EXCEPTION 'Account deletion refused' USING ERRCODE='42501';
  END IF;
  SELECT * INTO account FROM zhiban_account_opening.institution_admin_accounts
    WHERE tenant_id=p_tenant AND user_id=p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('zhiban-session-user:' || p_user::text,0));
  PERFORM set_config('app.tenant_id',p_tenant::text,true);
  PERFORM set_config('app.delete_institution_admin',p_user::text,true);

  DELETE FROM zhiban_account_opening.delegations WHERE tenant_id=p_tenant AND member_id=account.member_id;
  DELETE FROM zhiban_identity.audit_events WHERE subject_user_id=p_user OR actor_user_id=p_user;
  DELETE FROM zhiban_identity.sessions WHERE user_id=p_user;
  DELETE FROM zhiban_identity.credentials WHERE user_id=p_user;
  DELETE FROM zhiban_identity.credential_slots WHERE user_id=p_user;
  DELETE FROM zhiban_identity.role_grants WHERE tenant_id=p_tenant AND membership_id=account.member_id;
  DELETE FROM zhiban_identity.memberships WHERE tenant_id=p_tenant AND membership_id=account.member_id;
  DELETE FROM zhiban_account_opening.institution_admin_accounts WHERE user_id=p_user;
  DELETE FROM zhiban_identity.users WHERE user_id=p_user;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.delete_institution_admin(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.delete_institution_admin(uuid,uuid,uuid) TO zhiban_control_runtime;
