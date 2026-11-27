CREATE TABLE zhiban_account_opening.imported_accounts (
  tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants,
  login text NOT NULL, user_id uuid NOT NULL UNIQUE REFERENCES zhiban_identity.users,
  member_id uuid NOT NULL UNIQUE, grant_id uuid NOT NULL UNIQUE,
  role text NOT NULL CHECK(role IN ('STUDENT','TEACHER')),
  name text NOT NULL, actor_id uuid NOT NULL REFERENCES zhiban_identity.users,
  created_at bigint NOT NULL, PRIMARY KEY(tenant_id,login)
);
REVOKE ALL ON zhiban_account_opening.imported_accounts FROM PUBLIC;

CREATE POLICY imported_member_insert ON zhiban_identity.memberships FOR INSERT TO zhiban_identity_owner
WITH CHECK(session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
 AND status='ACTIVE' AND EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.member_id=memberships.membership_id AND a.user_id=memberships.user_id AND a.tenant_id=memberships.tenant_id));
CREATE POLICY imported_grant_insert ON zhiban_identity.role_grants FOR INSERT TO zhiban_identity_owner
WITH CHECK(session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
 AND EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a WHERE a.grant_id=role_grants.grant_id
 AND a.member_id=role_grants.membership_id AND a.tenant_id=role_grants.tenant_id AND a.role=role_grants.role_code
 AND role_grants.scope_kind=CASE a.role WHEN 'STUDENT' THEN 'SELF' ELSE 'TENANT' END));

DO $migration$
DECLARE ddl text; marker text := '   v_tenant:=NEW.tenant_id;';
BEGIN
 SELECT pg_get_functiondef('zhiban_identity.identity_membership_composition_consistency()'::regprocedure) INTO ddl;
 IF strpos(ddl,marker)=0 THEN RAISE EXCEPTION 'Unexpected Identity contract'; END IF;
 EXECUTE replace(ddl,marker,$branch$
   IF TG_OP='INSERT' THEN
     IF TG_TABLE_NAME='memberships' THEN
       IF EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
         WHERE a.tenant_id=NEW.tenant_id AND a.member_id=NEW.membership_id AND a.user_id=NEW.user_id)
       THEN RETURN NULL; END IF;
     ELSE
       IF EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
         WHERE a.tenant_id=NEW.tenant_id AND a.member_id=NEW.membership_id AND a.grant_id=NEW.grant_id)
       THEN RETURN NULL; END IF;
     END IF;
   END IF;
$branch$ || marker);
END $migration$;

CREATE POLICY imported_people_insert ON zhiban_academic.people FOR INSERT TO zhiban_identity_owner
WITH CHECK(EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=people.tenant_id AND a.member_id=people.membership_id));
CREATE POLICY imported_directory_insert ON zhiban_profile.directory_records FOR INSERT TO zhiban_identity_owner
WITH CHECK(EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=directory_records.tenant_id AND a.member_id=directory_records.membership_id));

CREATE FUNCTION zhiban_account_opening.import_user(t uuid,actor uuid,login text,label text,requested_role text,verifier text,
 uid uuid,mid uuid,gid uuid,cid uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE at_ms bigint:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
  existing zhiban_account_opening.imported_accounts%ROWTYPE;
  prior zhiban_account_opening.requests%ROWTYPE;
BEGIN
 IF session_user<>'zhiban_control_runtime' OR requested_role NOT IN('STUDENT','TEACHER')
   OR import_user.login !~ '^@?[a-z0-9][a-z0-9._-]{0,62}$' OR length(label) NOT BETWEEN 1 AND 80
 THEN RAISE EXCEPTION 'Import refused' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM zhiban_identity.tenants WHERE tenant_id=t AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Institution unavailable' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.tenant_id',t::text,true);
 IF NOT EXISTS(SELECT 1 FROM zhiban_identity.users WHERE user_id=actor AND status='ACTIVE') OR
   (NOT EXISTS(SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=actor AND revoked_at IS NULL
     AND valid_from<=at_ms AND (valid_until IS NULL OR valid_until>at_ms)) AND
    NOT EXISTS(SELECT 1 FROM zhiban_account_opening.delegations d
      JOIN zhiban_identity.memberships m ON m.tenant_id=d.tenant_id AND m.membership_id=d.member_id
      WHERE d.tenant_id=t AND m.user_id=actor AND d.enabled
        AND d.role_grant_id=zhiban_account_opening.admin_grant(t,m.membership_id,at_ms)))
 THEN RAISE EXCEPTION 'Import authority unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('account-login:' || ltrim(import_user.login,'@'),0));
 SELECT * INTO existing FROM zhiban_account_opening.imported_accounts WHERE tenant_id=t AND imported_accounts.login=import_user.login;
 IF FOUND THEN
   IF existing.name<>label OR existing.role<>requested_role THEN RAISE EXCEPTION 'Import conflict' USING ERRCODE='23505'; END IF;
   RETURN 'CLAIMED';
 END IF;
 SELECT * INTO prior FROM zhiban_account_opening.requests r
   WHERE r.tenant_id=t AND ltrim(r.login_reference,'@')=ltrim(import_user.login,'@') FOR UPDATE;
 IF FOUND THEN
   IF prior.name<>label OR prior.role<>requested_role OR prior.state<>'READY'
      OR EXISTS(SELECT 1 FROM zhiban_identity.credential_slots s WHERE s.user_id=prior.user_id)
   THEN RAISE EXCEPTION 'Existing account requires review' USING ERRCODE='23505'; END IF;
   uid:=prior.user_id;
 END IF;
 IF EXISTS(SELECT 1 FROM zhiban_account_opening.institution_admin_accounts a WHERE lower(a.login_name)=ltrim(import_user.login,'@'))
 OR EXISTS(SELECT 1 FROM zhiban_account_opening.requests r WHERE ltrim(r.login_reference,'@')=ltrim(import_user.login,'@') AND r.state<>'WITHDRAWN' AND r.id IS DISTINCT FROM prior.id)
 OR EXISTS(SELECT 1 FROM zhiban_onboarding.requests r WHERE r.subject_reference='EXCEL_LOGIN:' || import_user.login AND r.state<>'WITHDRAWN')
 OR EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a WHERE ltrim(a.login,'@')=ltrim(import_user.login,'@'))
 THEN RAISE EXCEPTION 'Login already registered' USING ERRCODE='23505'; END IF;
 IF prior.id IS NULL THEN
   INSERT INTO zhiban_identity.users(user_id,status,created_at,updated_at) VALUES(uid,'ACTIVE',at_ms,at_ms);
 ELSE
   PERFORM 1 FROM zhiban_identity.users WHERE user_id=uid AND status='ACTIVE' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable' USING ERRCODE='42501'; END IF;
 END IF;
 INSERT INTO zhiban_account_opening.imported_accounts VALUES(t,login,uid,mid,gid,requested_role,label,actor,at_ms);
 INSERT INTO zhiban_identity.memberships(membership_id,tenant_id,user_id,status,authorization_version,created_at,updated_at)
 VALUES(mid,t,uid,'ACTIVE',1,at_ms,at_ms);
 INSERT INTO zhiban_identity.role_grants(grant_id,tenant_id,membership_id,grant_ordinal,role_code,scope_kind,created_at,valid_from)
 VALUES(gid,t,mid,0,requested_role,CASE requested_role WHEN 'STUDENT' THEN 'SELF' ELSE 'TENANT' END,at_ms,at_ms);
 INSERT INTO zhiban_identity.credential_slots(user_id,credential_type,active_credential_id,generation,repository_revision,security_epoch,created_at,updated_at)
 VALUES(uid,'PASSWORD',cid,1,1,1,at_ms,at_ms);
 INSERT INTO zhiban_identity.credentials(credential_id,user_id,credential_type,generation,status,slot_revision,verifier_material,created_at,updated_at)
 VALUES(cid,uid,'PASSWORD',1,'ACTIVE',1,verifier,at_ms,at_ms);
 IF prior.id IS NOT NULL THEN
   UPDATE zhiban_account_opening.requests SET state='CLAIMED',credential_id=cid,revision=revision+1 WHERE id=prior.id;
 END IF;
 INSERT INTO zhiban_academic.people(tenant_id,membership_id,display_name) VALUES(t,mid,label);
 INSERT INTO zhiban_profile.directory_records(tenant_id,membership_id,formal_name,student_no,employee_no,updated_at)
 VALUES(t,mid,label,CASE requested_role WHEN 'STUDENT' THEN ltrim(login,'@') ELSE '' END,
   CASE requested_role WHEN 'TEACHER' THEN ltrim(login,'@') ELSE '' END,at_ms);
 RETURN 'CLAIMED';
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid) TO zhiban_control_runtime;

DO $migration$
DECLARE ddl text;
BEGIN
 SELECT pg_get_functiondef('zhiban_account_opening.account_login(text)'::regprocedure) INTO ddl;
 IF strpos(ddl,'SELECT a.user_id AS uid')=0 THEN RAISE EXCEPTION 'Unexpected login contract'; END IF;
 EXECUTE replace(ddl,'SELECT a.user_id AS uid',$branch$
 SELECT i.user_id AS uid FROM zhiban_account_opening.imported_accounts i WHERE ltrim(i.login,'@')=lower(p_login)
 UNION SELECT a.user_id AS uid$branch$);
 SELECT pg_get_functiondef('zhiban_account_opening.reserve_account_login()'::regprocedure) INTO ddl;
 ddl := regexp_replace(ddl,'\mlogin\M','reserved_login','g');
 EXECUTE replace(ddl,'IF EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts',
   'IF EXISTS (SELECT 1 FROM zhiban_account_opening.imported_accounts i WHERE ltrim(i.login,''@'')=reserved_login) OR EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts');
END $migration$;

GRANT SELECT ON zhiban_account_opening.imported_accounts TO zhiban_control_runtime;
