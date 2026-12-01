CREATE FUNCTION zhiban_account_opening.open_with_document_type(
 t uuid,actor uuid,login text,label text,requested_role text,verifier text,
 uid uuid,mid uuid,gid uuid,cid uuid,selected_type text,phone text,email text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET row_security=on AS $$
DECLARE outcome text;
BEGIN
 IF selected_type IS NULL OR selected_type NOT IN ('','护照','港澳居民来往内地通行证','台湾居民来往大陆通行证','港澳台居民居住证','其他')
    OR phone IS NULL OR phone !~ '^(1[3-9][0-9]{9}|[+][1-9][0-9]{7,14})$'
    OR (email IS NOT NULL AND (length(email)>254 OR email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))
 THEN RAISE EXCEPTION 'Opening details refused' USING ERRCODE='22023'; END IF;
 outcome:=zhiban_account_opening.import_user(t,actor,login,label,requested_role,verifier,uid,mid,gid,cid);
 -- A repeated login can be returned by import_user without creating a credential.
 -- Reject it here so a newly supplied initial password is never reported as installed.
 UPDATE zhiban_profile.directory_records SET document_type=selected_type,
   imported_phone=phone,imported_email=coalesce(email,''),revision=revision+1,
   updated_at=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
 WHERE tenant_id=t AND membership_id=mid;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account already exists' USING ERRCODE='23505'; END IF;
 SET CONSTRAINTS zhiban_identity.credential_slot_consistency,
   zhiban_identity.credential_history_consistency IMMEDIATE;
 RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION zhiban_account_opening.open_with_document_type(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION zhiban_account_opening.open_with_document_type(uuid,uuid,text,text,text,text,uuid,uuid,uuid,uuid,text,text,text) TO zhiban_control_runtime;
