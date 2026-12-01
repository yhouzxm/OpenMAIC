-- Additive course responsibility boundary. Existing applied migrations stay immutable.
CREATE TABLE zhiban_content.teacher_role_schema_migrations(version text PRIMARY KEY CHECK(version='0006'),checksum text NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'));
GRANT SELECT ON zhiban_content.teacher_role_schema_migrations TO zhiban_bridge_runtime;
CREATE OR REPLACE FUNCTION zhiban_content.lock_business_context(
 p_tenant_id uuid,p_resource_id uuid,p_offering_id uuid,p_actor_membership_id uuid,p_action text
) RETURNS TABLE(course_id uuid,course_status text,course_revision bigint,offering_status text,offering_revision bigint,
 relationship_id uuid,relationship_revision bigint,valid_from bigint,valid_until bigint,evaluated_at bigint)
LANGUAGE plpgsql VOLATILE PARALLEL UNSAFE SECURITY DEFINER
SET search_path=pg_catalog,zhiban_content,zhiban_academic,zhiban_identity,pg_temp SET row_security=on AS $$
DECLARE v_o zhiban_academic.offerings%ROWTYPE; v_c zhiban_academic.courses%ROWTYPE;
 v_relation record; v_now bigint; v_course uuid;
BEGIN
 IF session_user<>'zhiban_bridge_runtime' OR p_tenant_id IS DISTINCT FROM zhiban_identity.current_tenant_id()
    OR zhiban_identity.is_uuid_v7(p_tenant_id) IS DISTINCT FROM TRUE
    OR zhiban_identity.is_uuid_v7(p_offering_id) IS DISTINCT FROM TRUE
    OR zhiban_identity.is_uuid_v7(p_actor_membership_id) IS DISTINCT FROM TRUE
    OR p_action IS NULL OR p_action NOT IN ('TEACHER_WRITE','TEACHER_WITHDRAW','TEACHER_READ','STUDENT_READ')
    OR (p_resource_id IS NULL AND p_action<>'TEACHER_WRITE')
    OR (p_resource_id IS NOT NULL AND zhiban_identity.is_uuid_v7(p_resource_id) IS DISTINCT FROM TRUE) THEN
   RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501';
 END IF;
 SELECT o.course_id INTO v_course FROM zhiban_academic.offerings o WHERE o.tenant_id=p_tenant_id AND o.id=p_offering_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501'; END IF;
 SELECT c.* INTO v_c FROM zhiban_academic.courses c WHERE c.tenant_id=p_tenant_id AND c.id=v_course FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501'; END IF;
 SELECT o.* INTO v_o FROM zhiban_academic.offerings o WHERE o.tenant_id=p_tenant_id AND o.id=p_offering_id AND o.course_id=v_c.id FOR SHARE;
 IF NOT FOUND OR v_c.status='ARCHIVED' OR (p_action='TEACHER_WRITE' AND v_o.status<>'OPEN') THEN
   RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501';
 END IF;
 IF p_resource_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM zhiban_content.resources r
     WHERE r.tenant_id=p_tenant_id AND r.id=p_resource_id AND r.offering_id=p_offering_id
       AND r.kind='SLIDE_CONTENT' AND r.policy_version IN ('content-text-v1','content-png-v1','content-interactive-offline-v1')) THEN
   RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501';
 END IF;
 IF p_action IN ('TEACHER_WRITE','TEACHER_WITHDRAW') AND v_c.owner_membership_id IS DISTINCT FROM p_actor_membership_id THEN
   RAISE EXCEPTION 'Only the responsible course teacher may change content' USING ERRCODE='42501';
 END IF;
 IF p_action<>'STUDENT_READ' AND v_c.owner_membership_id=p_actor_membership_id THEN
   -- A course-owner relationship, never a fabricated offering assignment.
   SELECT v_c.id AS id,v_c.revision AS revision,0::bigint AS valid_from,NULL::bigint AS valid_until INTO v_relation;
 ELSIF p_action='STUDENT_READ' THEN
   SELECT e.id,e.revision,e.valid_from,e.valid_until INTO v_relation FROM zhiban_academic.enrollments e
    WHERE e.tenant_id=p_tenant_id AND e.offering_id=p_offering_id AND e.membership_id=p_actor_membership_id
      AND e.status='ACTIVE' ORDER BY e.id FOR SHARE;
 ELSE
   SELECT a.id,a.revision,a.valid_from,a.valid_until INTO v_relation FROM zhiban_academic.assignments a
    WHERE a.tenant_id=p_tenant_id AND a.offering_id=p_offering_id AND a.membership_id=p_actor_membership_id
      AND a.status='ACTIVE' ORDER BY a.id FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501'; END IF;
 v_now:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF v_relation.valid_from>v_now OR v_relation.valid_until IS NOT NULL THEN
   RAISE EXCEPTION 'Content business context rejected' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT v_c.id,v_c.status,v_c.revision,v_o.status,v_o.revision,
    v_relation.id::uuid,v_relation.revision::bigint,v_relation.valid_from::bigint,v_relation.valid_until::bigint,v_now;
 -- This is ONLY locked business facts. Caller MUST first invoke existing private
 -- Identity guard on THIS client and check a single current grant role+scope.
 -- NULL resource is only the CREATE path; the server allocates the resource ID.
END;
$$;

