-- Guardian consent audit trail for existing installations.
CREATE TABLE IF NOT EXISTS guardian_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consent_text_version VARCHAR(30) NOT NULL,
  consented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip_address INET,
  user_agent TEXT,
  UNIQUE(parent_id,student_id)
);
CREATE INDEX IF NOT EXISTS guardian_consents_student_idx ON guardian_consents(student_id,consented_at DESC);
