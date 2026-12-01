-- Reuse the authenticated, locked import path. Never grant direct contact writes to CONTROL.
CREATE FUNCTION zhiban_account_opening.import_user(t uuid,actor uuid,login text,label text,requested_role text,verifier text,
 uid uuid,mid uuid,gid uuid,cid uuid,document_mask text,phone text,email text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE outcome text; target uuid; prior_phone text; prior_email text;
BEGIN
 IF (phone IS NOT NULL AND phone !~ '^[+0-9][0-9 ()-]{2,31}$') OR
    (email IS NOT NULL AND (length(email)>254 OR email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
 THEN RAISE EXCEPTION 'Contact refused' USING ERRCODE='22023'; END IF;
 outcome:=zhiban_account_opening.import_user(t,actor,login,label,requested_role,verifier,uid,mid,gid,cid,document_mask);
 SELECT a.member_id INTO target FROM zhiban_account_opening.imported_accounts a
 WHERE a.tenant_id=t AND a.login=import_user.login;
 IF target IS NULL THEN RAISE EXCEPTION 'Imported member unavailable' USING ERRCODE='42501'; END IF;
 -- The predecessor holds the directory lock and rechecks current tenant/actor/delegation.
 SELECT d.imported_phone,d.imported_email INTO prior_phone,prior_email FROM zhiban_profile.directory_records d
 WHERE d.tenant_id=t AND d.membership_id=target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Directory unavailable' USING ERRCODE='42501'; END IF;
 IF (phone IS NOT NULL AND prior_phone<>'' AND prior_phone<>phone) OR
    (email IS NOT NULL AND prior_email<>'' AND prior_email<>email)
 THEN RAISE EXCEPTION 'Contact conflict' USING ERRCODE='23505'; END IF;
 IF (phone IS NOT NULL AND prior_phone='') OR (email IS NOT NULL AND prior_email='') THEN
   UPDATE zhiban_profile.directory_records SET imported_phone=coalesce(phone,imported_phone),
     imported_email=coalesce(email,imported_email),revision=revision+1,
     updated_at=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
   WHERE tenant_id=t AND membership_id=target;
 END IF;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.import_user(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text,text,text) TO zhiban_control_runtime;
