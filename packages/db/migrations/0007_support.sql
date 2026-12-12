-- 0007_support: 상담원 역할, 고객 1:1 문의, 답변 템플릿, 리뷰 신고 처리 기록
-- 이미 적용된 마이그레이션은 고치지 않는다. 바꿀 것이 생기면 다음 번호 파일을 새로 만든다.

-- users.role에 상담원(agent)을 더한다. SQLite는 CHECK를 고칠 수 없어 표를 다시 만든다.
-- 마이그레이션은 트랜잭션 안에서 돌아 외래 키를 끌 수 없으므로, 검사를 커밋 때로 미루고
-- 옛 행을 옮겨 담은 뒤 같은 id로 되돌려 넣는다. 세션은 users를 지울 때 함께 지워지므로 따로 옮겨 둔다.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE users_before_0007 AS SELECT * FROM users;
CREATE TABLE sessions_before_0007 AS SELECT * FROM sessions;
DROP TABLE users;

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  email         TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  -- customer 고객, agent 상담원, admin 운영자
  role          TEXT    NOT NULL CHECK (role IN ('customer', 'agent', 'admin')),
  -- 주문만 가진 고객은 로그인하지 않으므로 비밀번호가 없다. 형식: scrypt$<salt hex>$<hash hex>
  password_hash TEXT,
  phone         TEXT,
  address       TEXT,
  created_at    TEXT    NOT NULL
);

INSERT INTO users (id, email, name, role, password_hash, phone, address, created_at)
  SELECT id, email, name, role, password_hash, phone, address, created_at FROM users_before_0007 ORDER BY id;
INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
  SELECT token_hash, user_id, created_at, expires_at FROM sessions_before_0007;
DROP TABLE users_before_0007;
DROP TABLE sessions_before_0007;

-- 답변 템플릿. 상담원은 골라 쓰기만 한다(추가 · 수정 화면은 없다). 본문의 {고객명} 같은 자리는 문의 상세에서 채운다.
CREATE TABLE support_reply_templates (
  id         INTEGER PRIMARY KEY,
  category   TEXT    NOT NULL CHECK (category IN ('order_payment', 'delivery', 'return_refund', 'product', 'other')),
  title      TEXT    NOT NULL,
  body       TEXT    NOT NULL,
  sort_order INTEGER NOT NULL,
  updated_at TEXT    NOT NULL
);

-- 고객 1:1 문의와 그 답변(문의 하나에 답변 하나).
-- new 새 문의 → working 답변 중(상담원이 맡음) → answered 답변 완료
CREATE TABLE support_inquiries (
  id                 INTEGER PRIMARY KEY,
  customer_id        INTEGER NOT NULL REFERENCES users (id),
  -- 같은 고객이 같은 키로 다시 보내면 새 문의를 만들지 않고 처음 문의를 돌려준다.
  idempotency_key    TEXT    NOT NULL,
  order_id           INTEGER REFERENCES orders (id),
  category           TEXT    NOT NULL CHECK (category IN ('order_payment', 'delivery', 'return_refund', 'product', 'other')),
  title              TEXT    NOT NULL,
  body               TEXT    NOT NULL,
  status             TEXT    NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'working', 'answered')),
  assignee_id        INTEGER REFERENCES users (id),
  -- 「답변 중으로 두기」로 저장해 둔 쓰다 만 답변
  draft_answer       TEXT,
  answer_body        TEXT,
  answer_template_id INTEGER REFERENCES support_reply_templates (id),
  answered_by        INTEGER REFERENCES users (id),
  answered_at        TEXT,
  -- 답변이 고객에게 보낸 알림톡. 고객 번호가 없어 보내지 않았으면 비어 있다.
  answer_message_id  INTEGER REFERENCES partner_messages (id),
  created_at         TEXT    NOT NULL,
  updated_at         TEXT    NOT NULL,
  UNIQUE (customer_id, idempotency_key),
  CHECK ((status = 'answered') = (answered_at IS NOT NULL AND answer_body IS NOT NULL AND answered_by IS NOT NULL)),
  CHECK (status = 'new' OR assignee_id IS NOT NULL),
  CHECK (answer_message_id IS NULL OR status = 'answered')
);
CREATE INDEX support_inquiries_status ON support_inquiries (status, created_at);
CREATE INDEX support_inquiries_customer ON support_inquiries (customer_id, created_at);
CREATE INDEX support_inquiries_template ON support_inquiries (answer_template_id, answered_at);

-- 문의에 붙인 사진. 파일은 DB에 그대로 둔다(리뷰 사진과 같은 방식). inquiry_id가 NULL이면 올렸지만 아직 문의에 붙지 않은 사진이다(한 사람에 3장까지만 남는다).
CREATE TABLE support_inquiry_photos (
  id           INTEGER PRIMARY KEY,
  inquiry_id   INTEGER REFERENCES support_inquiries (id) ON DELETE CASCADE,
  customer_id  INTEGER NOT NULL REFERENCES users (id),
  position     INTEGER NOT NULL DEFAULT 0,
  content_type TEXT    NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data         BLOB    NOT NULL,
  created_at   TEXT    NOT NULL
);
CREATE INDEX support_inquiry_photos_inquiry ON support_inquiry_photos (inquiry_id, position);
CREATE INDEX support_inquiry_photos_pending ON support_inquiry_photos (customer_id, created_at) WHERE inquiry_id IS NULL;

-- 문의 상세가 주문 번호로 송장을, 고객 번호로 보낸 알림을 찾는다.
CREATE INDEX partner_parcels_order ON partner_parcels (order_number);
CREATE INDEX partner_messages_recipient ON partner_messages (recipient, created_at);

-- 리뷰 신고를 상담원 · 운영자가 확인한 기록. 비어 있으면 아직 처리하지 않은 신고다.
-- kept 그대로 둠, hidden 가림. 리뷰를 가리면 그 리뷰의 열린 신고가 모두 hidden으로 닫힌다.
ALTER TABLE review_reports ADD COLUMN resolution TEXT CHECK (resolution IN ('kept', 'hidden'));
ALTER TABLE review_reports ADD COLUMN resolved_by INTEGER REFERENCES users (id);
ALTER TABLE review_reports ADD COLUMN resolved_at TEXT;
CREATE INDEX review_reports_open ON review_reports (review_id) WHERE resolved_at IS NULL;
