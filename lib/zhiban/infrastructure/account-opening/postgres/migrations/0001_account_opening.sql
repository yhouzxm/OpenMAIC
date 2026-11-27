CREATE SCHEMA zhiban_account_opening AUTHORIZATION zhiban_identity_owner;
REVOKE ALL ON SCHEMA zhiban_account_opening FROM PUBLIC;
GRANT USAGE ON SCHEMA zhiban_account_opening TO zhiban_control_runtime,zhiban_auth_runtime;
CREATE TABLE zhiban_account_opening.schema_migrations(version text PRIMARY KEY,checksum text NOT NULL);
GRANT SELECT ON zhiban_account_opening.schema_migrations TO zhiban_control_runtime;

CREATE TABLE zhiban_account_opening.delegations (
 tenant_id uuid NOT NULL, member_id uuid NOT NULL, role_grant_id uuid NOT NULL REFERENCES zhiban_identity.role_grants(grant_id),
 enabled boolean NOT NULL, revision bigint NOT NULL CHECK(revision>0),
 PRIMARY KEY(tenant_id,member_id), FOREIGN KEY(tenant_id,member_id) REFERENCES zhiban_identity.memberships(tenant_id,membership_id)
);
CREATE TABLE zhiban_account_opening.requests (
 tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants(tenant_id), id uuid PRIMARY KEY,
 login_reference text NOT NULL CHECK(login_reference ~ '^@?[a-z0-9][a-z0-9._-]{0,62}$'),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 role text NOT NULL CHECK(role IN ('STUDENT','TEACHER')),
 submitted_by uuid NOT NULL REFERENCES zhiban_identity.users(user_id),
 created_at bigint NOT NULL, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 state text NOT NULL CHECK(state IN('PENDING','WITHDRAWN','READY','CLAIMED')),
 user_id uuid UNIQUE REFERENCES zhiban_identity.users(user_id),
 ticket_digest text UNIQUE CHECK(ticket_digest ~ '^[a-f0-9]{64}$'),
 expires_at bigint, issued_by uuid REFERENCES zhiban_identity.users(user_id),
 credential_id uuid REFERENCES zhiban_identity.credentials(credential_id),
 UNIQUE(tenant_id,login_reference),
 CHECK((state IN ('READY','CLAIMED'))=(user_id IS NOT NULL AND ticket_digest IS NOT NULL AND expires_at IS NOT NULL AND issued_by IS NOT NULL)),
 CHECK((state='CLAIMED')=(credential_id IS NOT NULL))
);
CREATE INDEX opening_pending ON zhiban_account_opening.requests(tenant_id,id) WHERE state='PENDING';
CREATE TABLE zhiban_account_opening.events(
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES zhiban_identity.tenants(tenant_id),
 target_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES zhiban_identity.users(user_id),
 action text NOT NULL CHECK(action IN('GRANT','REVOKE','REQUEST','WITHDRAW','DIRECT','APPROVE','REISSUE','CLAIM')),
 at bigint NOT NULL, facts jsonb NOT NULL
);
ALTER TABLE zhiban_account_opening.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_account_opening.requests FORCE ROW LEVEL SECURITY;
CREATE POLICY requests_owner ON zhiban_account_opening.requests TO zhiban_identity_owner USING(true) WITH CHECK(true);
CREATE POLICY requests_control ON zhiban_account_opening.requests TO zhiban_control_runtime USING(true) WITH CHECK(true);
ALTER TABLE zhiban_account_opening.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE zhiban_account_opening.events FORCE ROW LEVEL SECURITY;
CREATE POLICY events_owner ON zhiban_account_opening.events FOR INSERT TO zhiban_identity_owner WITH CHECK(true);
CREATE POLICY events_control ON zhiban_account_opening.events FOR INSERT TO zhiban_control_runtime WITH CHECK(true);
GRANT SELECT,INSERT,UPDATE ON zhiban_account_opening.delegations,zhiban_account_opening.requests TO zhiban_control_runtime;
GRANT INSERT ON zhiban_account_opening.events TO zhiban_control_runtime;

-- Callers hold the tenant row in SHARE mode. Identity membership/role mutations
-- take UPDATE on the same tenant row before writing the grant graph.
CREATE FUNCTION zhiban_account_opening.admin_grant(t uuid,m uuid,at bigint) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE result uuid;
BEGIN
 IF session_user <> 'zhiban_control_runtime' THEN RAISE EXCEPTION 'Opening refused' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.tenant_id',t::text,true);
 PERFORM 1 FROM zhiban_identity.memberships AS member
 JOIN zhiban_identity.users AS account ON account.user_id=member.user_id
 WHERE member.tenant_id=t AND member.membership_id=m AND member.status='ACTIVE' AND account.status='ACTIVE';
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT grant_id INTO result FROM zhiban_identity.role_grants
 WHERE tenant_id=t AND membership_id=m AND role_code='TENANT_ADMIN' AND scope_kind='TENANT' AND scope_id IS NULL
   AND revoked_at IS NULL AND valid_from<=at AND (valid_until IS NULL OR valid_until>at)
 ORDER BY valid_until DESC NULLS FIRST,grant_id LIMIT 1;
 RETURN result;
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.admin_grant(uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.admin_grant(uuid,uuid,bigint) TO zhiban_control_runtime;

CREATE FUNCTION zhiban_account_opening.lock_ticket(p_id uuid,p_digest text,p_revision bigint) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE r zhiban_account_opening.requests%ROWTYPE; at bigint;
BEGIN
 IF session_user <> 'zhiban_auth_runtime' OR p_digest !~ '^[a-f0-9]{64}$' THEN
   RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501';
 END IF;
 SELECT * INTO r FROM zhiban_account_opening.requests WHERE id=p_id AND ticket_digest=p_digest;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM zhiban_identity.users WHERE user_id=r.user_id AND status='ACTIVE' AND repository_revision=1 FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=r.user_id) THEN
   RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM zhiban_identity.tenants WHERE tenant_id=r.tenant_id AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM zhiban_account_opening.requests WHERE id=p_id AND ticket_digest=p_digest FOR UPDATE;
 at:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF NOT FOUND OR r.state NOT IN('READY','CLAIMED') OR r.expires_at<=at
 OR (p_revision IS NOT NULL AND (r.state<>'READY' OR r.revision<>p_revision)) THEN
   RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('claimId',r.id,'requestId',r.id,'tenantId',r.tenant_id,'userId',r.user_id,
 'name',r.name,'state',r.state,'revision',r.revision::text,'expiresAt',r.expires_at,'at',at);
END$$;

CREATE FUNCTION zhiban_account_opening.consume_ticket(p_id uuid,p_digest text,p_revision bigint,p_credential uuid,p_event bigint)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE ctx jsonb; at bigint;
BEGIN
 IF p_revision IS NULL THEN RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501'; END IF;
 ctx:=zhiban_account_opening.lock_ticket(p_id,p_digest,p_revision);
 at:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF at >= (ctx->>'expiresAt')::bigint OR NOT EXISTS(
   SELECT 1 FROM zhiban_identity.credential_slots WHERE user_id=(ctx->>'userId')::uuid
   AND active_credential_id=p_credential AND generation=1 AND repository_revision=1 AND security_epoch=1
 ) THEN RAISE EXCEPTION 'Claim rejected' USING ERRCODE='42501'; END IF;
 UPDATE zhiban_account_opening.requests SET state='CLAIMED',revision=revision+1,credential_id=p_credential WHERE id=p_id;
 INSERT INTO zhiban_account_opening.events VALUES(p_credential,(ctx->>'tenantId')::uuid,p_id,
 (ctx->>'userId')::uuid,'CLAIM',at,jsonb_build_object('credentialEventId',p_event));
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.lock_ticket(uuid,text,bigint),zhiban_account_opening.consume_ticket(uuid,text,bigint,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.lock_ticket(uuid,text,bigint),zhiban_account_opening.consume_ticket(uuid,text,bigint,uuid,bigint) TO zhiban_auth_runtime;

CREATE FUNCTION zhiban_account_opening.current_admin(t uuid,u uuid,at bigint)
RETURNS TABLE(member_id uuid,grant_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE member uuid; permission uuid;
BEGIN
 IF session_user <> 'zhiban_control_runtime' THEN RAISE EXCEPTION 'Opening refused' USING ERRCODE='42501'; END IF;
 PERFORM set_config('app.tenant_id',t::text,true);
 SELECT membership_id INTO member FROM zhiban_identity.memberships WHERE tenant_id=t AND user_id=u AND status='ACTIVE';
 IF NOT FOUND THEN RETURN; END IF;
 permission:=zhiban_account_opening.admin_grant(t,member,at);
 IF permission IS NOT NULL THEN RETURN QUERY SELECT member,permission; END IF;
END$$;
REVOKE ALL ON FUNCTION zhiban_account_opening.current_admin(uuid,uuid,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.current_admin(uuid,uuid,bigint) TO zhiban_control_runtime;
