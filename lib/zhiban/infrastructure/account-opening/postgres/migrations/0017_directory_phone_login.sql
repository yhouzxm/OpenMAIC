-- Exact directory alias lookup for ordinary imported accounts. SMS recovery never uses it.
CREATE FUNCTION zhiban_profile.normalize_login_phone(value text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
  SELECT CASE WHEN compact ~ '^(\+86|0086)?1[3-9][0-9]{9}$' THEN right(compact,11) END
  FROM (SELECT regexp_replace(value,'[ ()-]','','g') AS compact) x
$$;
REVOKE ALL ON FUNCTION zhiban_profile.normalize_login_phone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_profile.normalize_login_phone(text) TO zhiban_academic_runtime;

CREATE INDEX directory_login_phone_lookup ON zhiban_profile.directory_records
  (zhiban_profile.normalize_login_phone(coalesce(directory_phone,imported_phone)));

CREATE POLICY login_phone_record ON zhiban_profile.directory_records FOR SELECT TO zhiban_identity_owner
  USING (session_user='zhiban_auth_runtime'
    AND zhiban_profile.normalize_login_phone(coalesce(directory_phone,imported_phone))
        =current_setting('app.directory_phone_login',true));

-- Each dependent read is constrained to a directory row carrying the exact lookup number.
DO $migration$
DECLARE name text; schema_name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['memberships','role_grants','student_link_members','student_link_revocations'] LOOP
    schema_name := CASE WHEN name IN ('memberships','role_grants') THEN 'zhiban_identity' ELSE 'zhiban_profile' END;
    EXECUTE format(
      'CREATE POLICY login_phone_member ON %I.%I FOR SELECT TO zhiban_identity_owner
       USING (session_user=''zhiban_auth_runtime'' AND EXISTS (
         SELECT 1 FROM zhiban_profile.directory_records d WHERE d.tenant_id=%I.tenant_id
         AND d.membership_id=%I.membership_id AND zhiban_profile.normalize_login_phone(
           coalesce(d.directory_phone,d.imported_phone))=current_setting(''app.directory_phone_login'',true)
       ))', schema_name,name,name,name);
  END LOOP;
END
$migration$;

CREATE FUNCTION zhiban_account_opening.directory_phone_login(p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE result uuid;
  prior_phone text;
  at_ms bigint := floor(extract(epoch FROM statement_timestamp())*1000)::bigint;
BEGIN
  IF session_user<>'zhiban_auth_runtime' OR p_phone IS NULL OR p_phone !~ '^1[3-9][0-9]{9}$' THEN
    RETURN NULL;
  END IF;
  prior_phone := current_setting('app.directory_phone_login',true);
  PERFORM set_config('app.directory_phone_login',p_phone,true);
  WITH matches AS MATERIALIZED (
    SELECT a.tenant_id,a.member_id,a.user_id,
      CASE WHEN r.membership_id IS NULL THEN coalesce(l.primary_id,a.member_id) ELSE a.member_id END AS primary_id
    FROM zhiban_profile.directory_records d
    JOIN zhiban_account_opening.imported_accounts a ON a.tenant_id=d.tenant_id AND a.member_id=d.membership_id
    JOIN zhiban_identity.memberships m ON m.tenant_id=a.tenant_id AND m.membership_id=a.member_id AND m.user_id=a.user_id
    JOIN zhiban_identity.users u ON u.user_id=a.user_id
    JOIN zhiban_identity.tenants t ON t.tenant_id=a.tenant_id
    LEFT JOIN zhiban_profile.student_link_members l ON a.role='STUDENT' AND l.tenant_id=a.tenant_id AND l.membership_id=a.member_id
    LEFT JOIN zhiban_profile.student_link_revocations r ON r.tenant_id=l.tenant_id AND r.membership_id=l.membership_id
    WHERE zhiban_profile.normalize_login_phone(coalesce(d.directory_phone,d.imported_phone))=p_phone
      AND m.status='ACTIVE' AND u.status='ACTIVE' AND t.status='ACTIVE'
      AND EXISTS (SELECT 1 FROM zhiban_identity.role_grants g
        WHERE g.tenant_id=a.tenant_id AND g.membership_id=a.member_id AND g.role_code=a.role
          AND g.revoked_at IS NULL AND g.valid_from<=at_ms AND (g.valid_until IS NULL OR g.valid_until>at_ms))
      AND NOT EXISTS (SELECT 1 FROM zhiban_identity.role_grants g
        WHERE g.tenant_id=a.tenant_id AND g.membership_id=a.member_id AND g.role_code NOT IN ('STUDENT','TEACHER')
          AND g.revoked_at IS NULL AND g.valid_from<=at_ms AND (g.valid_until IS NULL OR g.valid_until>at_ms))
      AND NOT EXISTS (SELECT 1 FROM zhiban_identity.system_admin_grants g WHERE g.user_id=a.user_id
        AND g.revoked_at IS NULL AND g.valid_from<=at_ms AND (g.valid_until IS NULL OR g.valid_until>at_ms))
      AND NOT EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts i WHERE i.user_id=a.user_id)
  ), single_group AS (
    SELECT tenant_id,primary_id FROM matches GROUP BY tenant_id,primary_id
  )
  SELECT m.user_id INTO result FROM matches m JOIN single_group g
    ON m.tenant_id=g.tenant_id AND m.member_id=g.primary_id
  WHERE (SELECT count(*) FROM single_group)=1;
  PERFORM set_config('app.directory_phone_login',coalesce(prior_phone,''),true);
  RETURN result;
END
$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.directory_phone_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.directory_phone_login(text) TO zhiban_auth_runtime;
