-- Current owner is a resource relationship, never an Identity role by itself.
CREATE FUNCTION zhiban_teaching.identity_course_responsibility(p_tenant uuid,p_member uuid,p_course uuid)
RETURNS TABLE(tenant_id uuid,membership_id uuid,course_id uuid,course_revision bigint)
LANGUAGE plpgsql SECURITY DEFINER VOLATILE PARALLEL UNSAFE
SET search_path=pg_catalog SET row_security=on AS $$
BEGIN
 IF session_user<>'zhiban_runtime' OR p_tenant IS NULL OR p_member IS NULL OR p_course IS NULL
 OR p_tenant IS DISTINCT FROM zhiban_identity.current_tenant_id() THEN
  RAISE EXCEPTION 'Course responsibility rejected' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT c.tenant_id,p_member,c.id,c.revision FROM zhiban_academic.courses c
 WHERE c.tenant_id=p_tenant AND c.id=p_course AND c.owner_membership_id=p_member AND c.status<>'ARCHIVED'
 FOR SHARE;
END $$;
REVOKE ALL ON FUNCTION zhiban_teaching.identity_course_responsibility(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_teaching.identity_course_responsibility(uuid,uuid,uuid) TO zhiban_runtime;
