ALTER TABLE zhiban_academic.terms ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE zhiban_academic.classes ADD COLUMN active boolean NOT NULL DEFAULT true;
GRANT UPDATE(name,starts_on,ends_on,active,revision) ON zhiban_academic.terms TO zhiban_academic_runtime;
GRANT UPDATE(name,active) ON zhiban_academic.classes TO zhiban_academic_runtime;
