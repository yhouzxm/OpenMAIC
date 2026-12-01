-- Keep the validated import summary separate from the editable document classification.
ALTER TABLE zhiban_profile.directory_records
  ADD COLUMN document_type text CHECK (document_type IN (
    '', '身份证', '护照', '港澳居民来往内地通行证', '台湾居民来往大陆通行证', '港澳台居民居住证', '其他'
  ));
GRANT UPDATE(document_type) ON zhiban_profile.directory_records TO zhiban_academic_runtime;
