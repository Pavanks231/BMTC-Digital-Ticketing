CREATE TABLE bmtc.password_sessions (
  token_hash text PRIMARY KEY,
  account_role text NOT NULL CHECK (account_role IN ('passenger','admin','conductor')),
  subject text NOT NULL,
  credential_version text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_expiry ON bmtc.password_sessions(expires_at);
CREATE TABLE bmtc.login_limits (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX limit_expiry ON bmtc.login_limits(expires_at);
ALTER TABLE bmtc.password_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bmtc.login_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bmtc.password_sessions, bmtc.login_limits FROM PUBLIC, anon, authenticated;
