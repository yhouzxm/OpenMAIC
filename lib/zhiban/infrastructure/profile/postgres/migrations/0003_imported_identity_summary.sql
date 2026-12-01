-- Masked directory display only. Raw identity numbers and birth dates are not stored.
ALTER TABLE zhiban_profile.directory_records
 ADD COLUMN identity_type text NOT NULL DEFAULT '' CHECK(identity_type IN ('','身份证')),
 ADD COLUMN identity_number_mask text NOT NULL DEFAULT ''
   CHECK(identity_number_mask='' OR identity_number_mask ~ '^[1-9][0-9]{3}[*]{10}[0-9]{3}[0-9X]$'),
 ADD CONSTRAINT directory_identity_summary_pair CHECK((identity_type='')=(identity_number_mask=''));
-- Existing runtime SELECT is retained. Ordinary directory edits cannot write these columns.
