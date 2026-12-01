-- Separate SMS channel. Existing manual recovery and credential constraints still apply.
CREATE TABLE zhiban_account_opening.sms_phones (
  user_id uuid PRIMARY KEY REFERENCES zhiban_identity.users(user_id) ON DELETE CASCADE,
  phone_digest text NOT NULL UNIQUE CHECK (phone_digest ~ '^[a-f0-9]{64}$'),
  verified_at bigint NOT NULL CHECK (verified_at > 0)
);
CREATE TABLE zhiban_account_opening.sms_challenges (
  id uuid PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('BIND','RESET')),
  user_id uuid NOT NULL REFERENCES zhiban_identity.users(user_id) ON DELETE CASCADE,
  session_digest text CHECK (session_digest ~ '^[a-f0-9]{64}$'),
  phone_digest text NOT NULL CHECK (phone_digest ~ '^[a-f0-9]{64}$'),
  code_digest text NOT NULL CHECK (code_digest ~ '^[a-f0-9]{64}$'),
  slot_revision bigint NOT NULL CHECK (slot_revision > 0),
  expires_at bigint NOT NULL CHECK (expires_at > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  CHECK ((purpose = 'BIND') = (session_digest IS NOT NULL))
);
CREATE INDEX sms_challenges_expiry ON zhiban_account_opening.sms_challenges(expires_at);
CREATE TABLE zhiban_account_opening.sms_admissions (
  key text NOT NULL CHECK (key ~ '^[a-f0-9]{64}$'),
  window_start bigint NOT NULL,
  used integer NOT NULL CHECK (used BETWEEN 1 AND 120),
  PRIMARY KEY (key,window_start)
);
CREATE INDEX sms_admissions_expiry ON zhiban_account_opening.sms_admissions(window_start);
REVOKE ALL ON zhiban_account_opening.sms_phones,zhiban_account_opening.sms_challenges,zhiban_account_opening.sms_admissions FROM PUBLIC;
GRANT SELECT,INSERT ON zhiban_account_opening.sms_phones TO zhiban_auth_runtime;
GRANT SELECT,INSERT,DELETE ON zhiban_account_opening.sms_challenges,zhiban_account_opening.sms_admissions TO zhiban_auth_runtime;
GRANT UPDATE(attempts) ON zhiban_account_opening.sms_challenges TO zhiban_auth_runtime;
GRANT UPDATE(used) ON zhiban_account_opening.sms_admissions TO zhiban_auth_runtime;

-- Owner-only reads scoped to the one subject under review. The helper locks membership
-- rows to serialize with role additions and the user row to serialize with new grants.
CREATE POLICY sms_subject_members ON zhiban_identity.memberships FOR SELECT TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND user_id::text=current_setting('app.sms_subject',true));
CREATE POLICY sms_subject_member_lock ON zhiban_identity.memberships FOR UPDATE TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND user_id::text=current_setting('app.sms_subject',true))
WITH CHECK (false);
CREATE POLICY sms_subject_roles ON zhiban_identity.role_grants FOR SELECT TO zhiban_identity_owner
USING (session_user='zhiban_auth_runtime' AND EXISTS (
  SELECT 1 FROM zhiban_identity.memberships m WHERE m.tenant_id=role_grants.tenant_id
    AND m.membership_id=role_grants.membership_id AND m.user_id::text=current_setting('app.sms_subject',true)
));

CREATE FUNCTION zhiban_account_opening.sms_subject_lock(p_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE prior_subject text; eligible boolean;
BEGIN
  IF session_user <> 'zhiban_auth_runtime' THEN RETURN false; END IF;
  PERFORM 1 FROM zhiban_identity.users WHERE user_id=p_user AND status='ACTIVE' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM zhiban_account_opening.imported_accounts WHERE user_id=p_user)
     OR EXISTS (SELECT 1 FROM zhiban_identity.system_admin_grants WHERE user_id=p_user)
     OR EXISTS (SELECT 1 FROM zhiban_account_opening.institution_admin_accounts WHERE user_id=p_user)
  THEN RETURN false; END IF;
  prior_subject := current_setting('app.sms_subject',true);
  PERFORM set_config('app.sms_subject',p_user::text,true);
  PERFORM 1 FROM zhiban_identity.memberships WHERE user_id=p_user ORDER BY membership_id FOR UPDATE;
  eligible := NOT EXISTS (
    SELECT 1 FROM zhiban_identity.role_grants g
      JOIN zhiban_identity.memberships m USING(tenant_id,membership_id)
      WHERE m.user_id=p_user AND g.role_code='TENANT_ADMIN'
  );
  PERFORM set_config('app.sms_subject',coalesce(prior_subject,''),true);
  RETURN eligible;
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.sms_subject_lock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.sms_subject_lock(uuid) TO zhiban_auth_runtime;
