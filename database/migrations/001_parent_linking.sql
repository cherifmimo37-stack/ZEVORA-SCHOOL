-- Migration 001: privacy-first parent/student account linking
ALTER TABLE users ADD COLUMN IF NOT EXISTS parent_link_code VARCHAR(12);
CREATE UNIQUE INDEX IF NOT EXISTS users_parent_link_code_uidx ON users(parent_link_code) WHERE parent_link_code IS NOT NULL;
CREATE TABLE IF NOT EXISTS parent_link_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE(parent_id,student_id)
);
CREATE INDEX IF NOT EXISTS parent_link_student_status_idx ON parent_link_requests(student_id,status);
