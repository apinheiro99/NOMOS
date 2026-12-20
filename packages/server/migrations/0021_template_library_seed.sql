-- Up Migration
-- Says the shipped templates were already put in the library, so that deleting them is for good.
CREATE TABLE template_library_seed (
  only_one boolean PRIMARY KEY DEFAULT true CHECK (only_one)
);
INSERT INTO template_library_seed SELECT true WHERE EXISTS (SELECT 1 FROM template_versions);
