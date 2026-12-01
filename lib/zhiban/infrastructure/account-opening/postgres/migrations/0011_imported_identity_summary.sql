-- Only the existing authorized import path can populate an imported member's masked summary.
CREATE POLICY imported_directory_read ON zhiban_profile.directory_records FOR SELECT TO zhiban_identity_owner
USING(session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
 AND EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=directory_records.tenant_id AND a.member_id=directory_records.membership_id));
CREATE POLICY imported_directory_update ON zhiban_profile.directory_records FOR UPDATE TO zhiban_identity_owner
USING(session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
 AND EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=directory_records.tenant_id AND a.member_id=directory_records.membership_id))
WITH CHECK(session_user='zhiban_control_runtime' AND tenant_id=zhiban_identity.current_tenant_id()
 AND EXISTS(SELECT 1 FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=directory_records.tenant_id AND a.member_id=directory_records.membership_id));

CREATE FUNCTION zhiban_account_opening.import_user(t uuid,actor uuid,login text,label text,requested_role text,verifier text,
 uid uuid,mid uuid,gid uuid,cid uuid,document_mask text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE outcome text; target uuid; previous text;
BEGIN
 IF document_mask IS NULL OR document_mask !~ '^[1-9][0-9]{3}[*]{10}[0-9]{3}[0-9X]$'
 THEN RAISE EXCEPTION 'Identity summary refused' USING ERRCODE='42501'; END IF;
 -- The original function rechecks the tenant, actor and live delegated/system authority,
 -- and holds the same locks through this transaction. Its repeat path never resets credentials.
 outcome:=zhiban_account_opening.import_user(t,actor,login,label,requested_role,verifier,uid,mid,gid,cid);
 SELECT a.member_id INTO target FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=t AND a.login=import_user.login;
 IF target IS NULL THEN RAISE EXCEPTION 'Imported member unavailable' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('profile-target:'||t::text||':'||target::text||':directory',0));
 SELECT d.identity_number_mask INTO previous FROM zhiban_profile.directory_records d
 WHERE d.tenant_id=t AND d.membership_id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Directory unavailable' USING ERRCODE='42501'; END IF;
 IF previous<>'' AND previous<>document_mask
 THEN RAISE EXCEPTION 'Identity summary conflict' USING ERRCODE='23505'; END IF;
 IF previous='' THEN
   UPDATE zhiban_profile.directory_records SET identity_type='身份证',identity_number_mask=document_mask,
     revision=revision+1,updated_at=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
   WHERE tenant_id=t AND membership_id=target;
 END IF;
 -- Run the original deferred credential invariants while still inside this
 -- owner-scoped operation; CONTROL_RUNTIME deliberately cannot read credentials.
 SET CONSTRAINTS zhiban_identity.credential_slot_consistency,
   zhiban_identity.credential_history_consistency IMMEDIATE;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text) TO zhiban_control_runtime;
