CREATE TABLE bmtc.concession_evidence (
  request_id bigint PRIMARY KEY REFERENCES bmtc.concession_requests(request_id) ON DELETE CASCADE,
  evidence_name varchar(100) NOT NULL,
  document_image bytea NOT NULL,
  selfie_image bytea
);
ALTER TABLE bmtc.concession_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON bmtc.concession_evidence FROM PUBLIC, anon, authenticated;
