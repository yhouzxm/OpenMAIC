-- Imported offering normalization retains its UUID, Enrollment and historical references.
-- The application requires a current tenant administrator, revision and legacy reg_ code.
-- Existing tenant RLS and the unique (tenant_id,term_id,code) constraint remain authoritative.
GRANT UPDATE(code) ON zhiban_academic.offerings TO zhiban_academic_runtime;
