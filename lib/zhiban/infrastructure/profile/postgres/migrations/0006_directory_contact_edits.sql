-- Keep imported contacts and identity summaries as source records. The directory can override their display.
ALTER TABLE zhiban_profile.directory_records
  ADD COLUMN directory_phone text CHECK (directory_phone IS NULL OR directory_phone='' OR directory_phone ~ '^[+0-9][0-9 ()-]{2,31}$'),
  ADD COLUMN directory_email text CHECK (directory_email IS NULL OR (length(directory_email)<=254 AND (directory_email='' OR directory_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'))),
  ADD COLUMN corrected_document_type text CHECK (corrected_document_type IN (
    '身份证', '护照', '港澳居民来往内地通行证', '台湾居民来往大陆通行证', '港澳台居民居住证', '其他'
  )),
  ADD COLUMN corrected_document_mask text,
  ADD CONSTRAINT directory_corrected_document_pair CHECK (
    (corrected_document_type IS NULL AND corrected_document_mask IS NULL) OR
    (corrected_document_type IS NOT NULL AND corrected_document_mask IS NOT NULL AND
      CASE WHEN corrected_document_type='身份证' THEN corrected_document_mask ~ '^[1-9][0-9]{3}[*]{10}[0-9]{3}[0-9X]$'
        ELSE corrected_document_mask ~ '^[*]{4}[A-Z0-9.-]{0,4}$' END)
  );
GRANT UPDATE(directory_phone,directory_email,corrected_document_type,corrected_document_mask)
  ON zhiban_profile.directory_records TO zhiban_academic_runtime;
