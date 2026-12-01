-- Extend 0014 without altering applied SQL. An institution administrator is scoped to its own active membership.
CREATE POLICY admin_password_actor_members_lock ON zhiban_identity.memberships FOR UPDATE TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND user_id::text=current_setting('app.admin_password_actor',true)
 AND tenant_id::text=current_setting('app.admin_password_tenant',true)) WITH CHECK (false);
CREATE POLICY admin_password_actor_roles_read ON zhiban_identity.role_grants FOR SELECT TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND tenant_id::text=current_setting('app.admin_password_tenant',true)
 AND EXISTS (SELECT 1 FROM zhiban_identity.memberships m WHERE m.tenant_id=role_grants.tenant_id
 AND m.membership_id=role_grants.membership_id AND m.user_id::text=current_setting('app.admin_password_actor',true)));
CREATE POLICY admin_password_actor_roles_lock ON zhiban_identity.role_grants FOR UPDATE TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND tenant_id::text=current_setting('app.admin_password_tenant',true)
 AND EXISTS (SELECT 1 FROM zhiban_identity.memberships m WHERE m.tenant_id=role_grants.tenant_id
 AND m.membership_id=role_grants.membership_id AND m.user_id::text=current_setting('app.admin_password_actor',true))) WITH CHECK (false);
CREATE OR REPLACE FUNCTION zhiban_account_opening.admin_password_target(p_actor uuid,p_tenant uuid,p_member uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE target uuid; old_subject text; old_tenant text; old_actor text; at_time bigint; allowed boolean;
BEGIN
 IF session_user<>'zhiban_auth_runtime' THEN RETURN NULL; END IF;
 old_subject:=current_setting('app.admin_password_subject',true);
 old_tenant:=current_setting('app.admin_password_tenant',true);
 old_actor:=current_setting('app.admin_password_actor',true);
 PERFORM set_config('app.admin_password_tenant',p_tenant::text,true);
 SELECT m.user_id INTO target FROM zhiban_identity.memberships m WHERE m.tenant_id=p_tenant AND m.membership_id=p_member;
 IF target IS NULL OR target=p_actor THEN
   PERFORM set_config('app.admin_password_tenant',coalesce(old_tenant,''),true); RETURN NULL;
 END IF;
 PERFORM set_config('app.admin_password_actor',p_actor::text,true);
 -- Sorted user locks also fence new global grants and new memberships (FK key-share).
 PERFORM 1 FROM zhiban_identity.users WHERE user_id IN (p_actor,target) ORDER BY user_id FOR UPDATE;
 PERFORM 1 FROM zhiban_identity.tenants WHERE tenant_id=p_tenant AND status='ACTIVE' FOR SHARE;
 allowed:=FOUND;
 PERFORM set_config('app.admin_password_subject',target::text,true);
 -- All memberships fence new TENANT_ADMIN grants, including another institution.
 PERFORM 1 FROM zhiban_identity.memberships WHERE user_id=target OR (user_id=p_actor AND tenant_id=p_tenant) ORDER BY membership_id FOR UPDATE;
 PERFORM 1 FROM zhiban_identity.role_grants g WHERE EXISTS (
   SELECT 1 FROM zhiban_identity.memberships m WHERE (m.user_id=target OR (m.user_id=p_actor AND m.tenant_id=p_tenant)) AND m.tenant_id=g.tenant_id AND m.membership_id=g.membership_id)
   ORDER BY grant_id FOR SHARE;
 PERFORM 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_actor ORDER BY grant_id FOR SHARE;
 at_time:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 allowed:=allowed
 AND EXISTS (SELECT 1 FROM zhiban_identity.users WHERE user_id=p_actor AND status='ACTIVE')
 AND EXISTS (SELECT 1 FROM zhiban_identity.users WHERE user_id=target AND status='ACTIVE')
 AND (EXISTS (SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_actor AND revoked_at IS NULL
   AND valid_from<=at_time AND (valid_until IS NULL OR at_time<valid_until))
   OR EXISTS (SELECT 1 FROM zhiban_identity.memberships m JOIN zhiban_identity.role_grants g USING(tenant_id,membership_id)
     WHERE m.tenant_id=p_tenant AND m.user_id=p_actor AND m.status='ACTIVE'
       AND g.role_code='TENANT_ADMIN' AND g.scope_kind='TENANT' AND g.scope_id IS NULL
       AND g.revoked_at IS NULL AND g.valid_from<=at_time AND (g.valid_until IS NULL OR at_time<g.valid_until)))
 AND EXISTS (SELECT 1 FROM zhiban_identity.memberships WHERE tenant_id=p_tenant AND membership_id=p_member AND user_id=target AND status='ACTIVE')
 AND EXISTS (SELECT 1 FROM zhiban_identity.role_grants WHERE tenant_id=p_tenant AND membership_id=p_member
   AND role_code IN ('TEACHER','STUDENT') AND revoked_at IS NULL AND valid_from<=at_time AND (valid_until IS NULL OR at_time<valid_until))
 AND NOT EXISTS (SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=target)
 AND NOT EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts WHERE user_id=target)
 AND NOT EXISTS (SELECT 1 FROM zhiban_identity.role_grants g JOIN zhiban_identity.memberships m USING(tenant_id,membership_id)
   WHERE m.user_id=target AND g.role_code='TENANT_ADMIN');
 PERFORM set_config('app.admin_password_actor',coalesce(old_actor,''),true);
 PERFORM set_config('app.admin_password_subject',coalesce(old_subject,''),true);
 PERFORM set_config('app.admin_password_tenant',coalesce(old_tenant,''),true);
 RETURN CASE WHEN allowed THEN target ELSE NULL END;
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.admin_password_target(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.admin_password_target(uuid,uuid,uuid) TO zhiban_auth_runtime;
