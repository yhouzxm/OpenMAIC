ALTER TABLE zhiban_account_opening.institution_admin_accounts
  ADD COLUMN display_name text CHECK (length(btrim(display_name)) BETWEEN 1 AND 80);

GRANT SELECT (tenant_id,user_id,login_name,display_name), UPDATE (display_name)
  ON zhiban_account_opening.institution_admin_accounts TO zhiban_control_runtime;

CREATE FUNCTION zhiban_account_opening.account_login(p_login text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
  SELECT CASE WHEN count(*)=1 THEN min(uid::text)::uuid END FROM (
      SELECT a.user_id AS uid FROM zhiban_account_opening.institution_admin_accounts a
        WHERE a.login_name=p_login
      UNION
      SELECT r.user_id AS uid FROM zhiban_account_opening.requests r
        WHERE r.state='CLAIMED' AND ltrim(r.login_reference,'@')=p_login
      UNION
      SELECT o.planned_user_id FROM zhiban_onboarding.requests o
        WHERE o.state='CLAIMED' AND left(o.subject_reference,12)='EXCEL_LOGIN:'
          AND lower(ltrim(substr(o.subject_reference,13),'@'))=p_login
    ) candidates WHERE session_user='zhiban_auth_runtime'
$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.account_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.account_login(text) TO zhiban_auth_runtime;

-- The login page has no institution selector, so names must be unique across
-- opening paths. Serialize writes to the same normalized login.
CREATE FUNCTION zhiban_account_opening.reserve_account_login()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE login text;
BEGIN
  IF TG_TABLE_NAME='institution_admin_accounts' THEN
    login := NEW.login_name;
  ELSIF TG_TABLE_SCHEMA='zhiban_account_opening' THEN
    login := ltrim(NEW.login_reference,'@');
  ELSE
    IF left(NEW.subject_reference,12)<>'EXCEL_LOGIN:' THEN RETURN NEW; END IF;
    login := lower(ltrim(substr(NEW.subject_reference,13),'@'));
  END IF;
  IF login ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Reserved account login' USING ERRCODE='23505';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('account-login:' || login,0));
  IF EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a WHERE a.login_name=login)
     OR EXISTS (SELECT 1 FROM zhiban_account_opening.requests r
       WHERE ltrim(r.login_reference,'@')=login AND r.state<>'WITHDRAWN')
     OR EXISTS (SELECT 1 FROM zhiban_onboarding.requests o
       WHERE left(o.subject_reference,12)='EXCEL_LOGIN:'
       AND lower(ltrim(substr(o.subject_reference,13),'@'))=login AND o.state<>'WITHDRAWN') THEN
    RAISE EXCEPTION 'Account login already registered' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.reserve_account_login() FROM PUBLIC;
CREATE TRIGGER reserve_institution_admin_login BEFORE INSERT ON zhiban_account_opening.institution_admin_accounts
  FOR EACH ROW EXECUTE FUNCTION zhiban_account_opening.reserve_account_login();
CREATE TRIGGER reserve_delegated_login BEFORE INSERT ON zhiban_account_opening.requests
  FOR EACH ROW EXECUTE FUNCTION zhiban_account_opening.reserve_account_login();
CREATE TRIGGER reserve_imported_login BEFORE INSERT ON zhiban_onboarding.requests
  FOR EACH ROW EXECUTE FUNCTION zhiban_account_opening.reserve_account_login();

-- Preserve the existing authorization, ordering and pagination contract.
DO $migration$
DECLARE ddl text; original text;
BEGIN
  SELECT pg_get_functiondef('zhiban_account_opening.platform_members(uuid,uuid,text,uuid,uuid[])'::regprocedure) INTO original;
  ddl := replace(original, 'coalesce(r.name, o.name,', 'coalesce(a.display_name, r.name, o.name,');
  ddl := replace(ddl, 'coalesce(r.login_reference, o.subject_reference,', 'coalesce(a.login_name, r.login_reference, o.subject_reference,');
  ddl := replace(ddl, 'FROM zhiban_identity.memberships m' || chr(10),
    'FROM zhiban_identity.memberships m LEFT JOIN zhiban_account_opening.institution_admin_accounts a ON a.tenant_id=m.tenant_id AND a.user_id=m.user_id' || chr(10));
  -- Apply the new join only inside the candidate query where the name is projected.
  IF ddl=original OR strpos(ddl,'coalesce(a.display_name')=0 OR strpos(ddl,'coalesce(a.login_name')=0 THEN
    RAISE EXCEPTION 'Unexpected platform directory contract';
  END IF;
  EXECUTE ddl;
END
$migration$;

CREATE FUNCTION zhiban_account_opening.platform_account_names(p_tenant uuid,p_users uuid[])
RETURNS TABLE("userId" uuid, login text) LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,pg_temp AS $$
  SELECT u.id, coalesce(a.login_name, ltrim(r.login_reference,'@'),
    CASE WHEN left(o.subject_reference,12)='EXCEL_LOGIN:' THEN ltrim(substr(o.subject_reference,13),'@') END)
  FROM unnest(p_users) u(id)
  LEFT JOIN zhiban_account_opening.institution_admin_accounts a ON a.tenant_id=p_tenant AND a.user_id=u.id
  LEFT JOIN zhiban_account_opening.requests r ON r.tenant_id=p_tenant AND r.user_id=u.id
  LEFT JOIN zhiban_onboarding.requests o ON o.tenant_id=p_tenant AND o.planned_user_id=u.id
$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.platform_account_names(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.platform_account_names(uuid,uuid[]) TO zhiban_control_runtime;

DO $migration$
DECLARE ddl text;
BEGIN
  SELECT pg_get_functiondef('zhiban_account_opening.lock_ticket(uuid,text,bigint)'::regprocedure) INTO ddl;
  IF strpos(ddl, '''name'',r.name')=0 THEN RAISE EXCEPTION 'Unexpected opening ticket contract'; END IF;
  EXECUTE replace(ddl, '''name'',r.name', '''name'',r.name,''login'',ltrim(r.login_reference,''@'')');

  SELECT pg_get_functiondef('zhiban_onboarding.lock_claim(uuid,text,bigint)'::regprocedure) INTO ddl;
  IF strpos(ddl, '''name'',label')=0 THEN RAISE EXCEPTION 'Unexpected onboarding claim contract'; END IF;
  EXECUTE replace(ddl, '''name'',label', $expression$'name',label,'login',
    (SELECT ltrim(substr(o.subject_reference,13),'@') FROM zhiban_onboarding.requests o
     WHERE o.id=c.request_id AND o.tenant_id=c.tenant_id AND left(o.subject_reference,12)='EXCEL_LOGIN:')$expression$);
END
$migration$;
