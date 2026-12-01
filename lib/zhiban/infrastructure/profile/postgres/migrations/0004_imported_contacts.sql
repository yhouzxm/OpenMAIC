-- Source contact data is scoped to the existing tenant directory and RLS policies.
ALTER TABLE zhiban_profile.directory_records
 ADD COLUMN imported_phone text NOT NULL DEFAULT '' CHECK(imported_phone='' OR imported_phone ~ '^[+0-9][0-9 ()-]{2,31}$'),
 ADD COLUMN imported_email text NOT NULL DEFAULT '' CHECK(length(imported_email)<=254 AND (imported_email='' OR imported_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'));
