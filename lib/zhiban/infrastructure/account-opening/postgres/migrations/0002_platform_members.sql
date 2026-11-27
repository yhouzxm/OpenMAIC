-- Read-only roster for platform account administration. The caller holds the
-- tenant and live system-admin grant locks in the account-opening transaction.
CREATE FUNCTION zhiban_account_opening.platform_members(
  p_tenant uuid, p_actor uuid, p_query text, p_after uuid, p_name_matches uuid[]
) RETURNS TABLE (
  "userId" uuid, "memberId" uuid, "cursorId" uuid, name text, "accountStatus" text,
  "membershipStatus" text, roles text[], eligible boolean, enabled boolean
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET row_security = on AS $$
DECLARE p_at bigint := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
BEGIN
  IF session_user <> 'zhiban_control_runtime' OR p_tenant IS NULL OR p_actor IS NULL
     OR p_query IS NULL OR length(p_query) > 120
     OR cardinality(p_name_matches) IS NULL OR cardinality(p_name_matches) > 21
     OR NOT EXISTS (SELECT 1 FROM zhiban_identity.tenants t WHERE t.tenant_id=p_tenant AND t.status='ACTIVE')
     OR NOT EXISTS (
    SELECT 1 FROM zhiban_identity.system_admin_grants g
    WHERE g.user_id = p_actor AND g.revoked_at IS NULL AND g.valid_from <= p_at
      AND (g.valid_until IS NULL OR g.valid_until > p_at)
  ) THEN
    RAISE EXCEPTION 'Platform directory refused' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.tenant_id', p_tenant::text, true);
  RETURN QUERY
  WITH candidates AS (
    SELECT m.user_id AS uid, m.membership_id AS mid, m.membership_id AS cursor_id, m.status AS member_status,
      coalesce(r.name, o.name, '') AS display_name,
      coalesce(r.login_reference, o.subject_reference, '') AS login_reference
    FROM zhiban_identity.memberships m
    LEFT JOIN zhiban_account_opening.requests r ON r.tenant_id=m.tenant_id AND r.user_id=m.user_id
    LEFT JOIN zhiban_onboarding.requests o ON o.tenant_id=m.tenant_id AND o.planned_user_id=m.user_id
    WHERE m.tenant_id=p_tenant AND (p_after IS NULL OR m.membership_id>p_after)
    UNION ALL
    SELECT r.user_id, NULL::uuid, r.user_id, NULL::text, r.name, r.login_reference
    FROM zhiban_account_opening.requests r
    WHERE r.tenant_id=p_tenant AND r.user_id IS NOT NULL
      AND (p_after IS NULL OR r.user_id>p_after)
      AND NOT EXISTS (SELECT 1 FROM zhiban_identity.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=r.user_id)
    UNION ALL
    SELECT o.planned_user_id, NULL::uuid, o.planned_user_id, NULL::text, o.name, o.subject_reference
    FROM zhiban_onboarding.requests o
    WHERE o.tenant_id=p_tenant AND o.planned_user_id IS NOT NULL
      AND (p_after IS NULL OR o.planned_user_id>p_after)
      AND NOT EXISTS (SELECT 1 FROM zhiban_identity.memberships m WHERE m.tenant_id=p_tenant AND m.user_id=o.planned_user_id)
      AND NOT EXISTS (SELECT 1 FROM zhiban_account_opening.requests r WHERE r.tenant_id=p_tenant AND r.user_id=o.planned_user_id)
  ), page AS (
    SELECT c.*, u.status AS account_status
    FROM candidates c JOIN zhiban_identity.users u ON u.user_id=c.uid
    WHERE p_query='' OR c.mid=ANY(p_name_matches) OR strpos(lower(c.display_name),lower(p_query))>0
      OR lower(p_query) IN (c.uid::text,c.mid::text,lower(c.login_reference),
        lower(regexp_replace(c.login_reference,'^EXCEL_LOGIN:','')))
    ORDER BY c.cursor_id,c.mid NULLS LAST LIMIT 21
  )
  SELECT p.uid,p.mid,p.cursor_id,p.display_name,p.account_status,p.member_status,
    ARRAY(SELECT DISTINCT g.role_code FROM zhiban_identity.role_grants g
      WHERE g.tenant_id=p_tenant AND g.membership_id=p.mid AND g.revoked_at IS NULL
        AND g.valid_from<=p_at AND (g.valid_until IS NULL OR g.valid_until>p_at)
      ORDER BY g.role_code),
    grant_point.id IS NOT NULL,
    coalesce(del.enabled AND del.role_grant_id=grant_point.id,false)
  FROM page p
  LEFT JOIN LATERAL (SELECT zhiban_account_opening.admin_grant(p_tenant,p.mid,p_at) AS id) grant_point ON p.mid IS NOT NULL
  LEFT JOIN zhiban_account_opening.delegations del ON del.tenant_id=p_tenant AND del.member_id=p.mid
  ORDER BY p.cursor_id,p.mid NULLS LAST;
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.platform_members(uuid,uuid,text,uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.platform_members(uuid,uuid,text,uuid,uuid[]) TO zhiban_control_runtime;
