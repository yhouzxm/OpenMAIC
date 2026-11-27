-- Deletes are tenant-scoped and foreign keys retain dependent teaching history.
GRANT DELETE ON zhiban_academic.terms, zhiban_academic.courses,
  zhiban_academic.classes, zhiban_academic.offerings TO zhiban_academic_runtime;
