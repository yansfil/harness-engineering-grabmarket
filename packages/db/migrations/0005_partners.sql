-- 바깥 시스템(가짜 결제사 · 택배사 · 알림 채널)이 자기 쪽에 남기는 기록과, 그랩마켓이 결제사 웹훅을 받은 기록.
-- partner_로 시작하는 테이블은 바깥 회사의 데이터다. 그랩마켓 코드는 partners 모듈의 서비스로만 읽고 쓴다.

-- 결제사 거래. 가맹점(그랩마켓)이 보낸 멱등 키 하나에 거래 하나.
CREATE TABLE partner_payments (
  id               TEXT    PRIMARY KEY,
  idempotency_key  TEXT    NOT NULL UNIQUE,
  order_number     TEXT    NOT NULL,
  amount           INTEGER NOT NULL CHECK (amount > 0),
  cancelled_amount INTEGER NOT NULL DEFAULT 0 CHECK (cancelled_amount >= 0 AND cancelled_amount <= amount),
  -- approved, partially_cancelled, cancelled
  status           TEXT    NOT NULL,
  card_label       TEXT    NOT NULL,
  approved_at      TEXT    NOT NULL,
  updated_at       TEXT    NOT NULL
);
CREATE INDEX partner_payments_order ON partner_payments (order_number);
CREATE INDEX partner_payments_approved ON partner_payments (approved_at);

-- 결제사 거래 취소(전체 · 부분). 같은 멱등 키의 취소는 한 번만 반영된다.
CREATE TABLE partner_payment_cancels (
  id              INTEGER PRIMARY KEY,
  payment_id      TEXT    NOT NULL REFERENCES partner_payments (id),
  idempotency_key TEXT    NOT NULL UNIQUE,
  amount          INTEGER NOT NULL CHECK (amount > 0),
  reason          TEXT    NOT NULL,
  created_at      TEXT    NOT NULL
);
CREATE INDEX partner_payment_cancels_payment ON partner_payment_cancels (payment_id);

-- 결제사 콘솔의 거래 기록(시간순 한 줄씩)
CREATE TABLE partner_payment_logs (
  id         INTEGER PRIMARY KEY,
  payment_id TEXT    NOT NULL REFERENCES partner_payments (id),
  message    TEXT    NOT NULL,
  at         TEXT    NOT NULL
);
CREATE INDEX partner_payment_logs_payment ON partner_payment_logs (payment_id, id);

-- 결제사가 가맹점에 보내는 웹훅 이벤트와, 보낼 때마다의 응답
CREATE TABLE partner_webhook_events (
  id         TEXT    PRIMARY KEY,
  payment_id TEXT    NOT NULL REFERENCES partner_payments (id),
  -- payment.approved, payment.cancelled
  type       TEXT    NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT    NOT NULL
);
CREATE INDEX partner_webhook_events_payment ON partner_webhook_events (payment_id, created_at);

CREATE TABLE partner_webhook_deliveries (
  id              INTEGER PRIMARY KEY,
  event_id        TEXT    NOT NULL REFERENCES partner_webhook_events (id),
  response_status INTEGER NOT NULL,
  delivered_at    TEXT    NOT NULL
);
CREATE INDEX partner_webhook_deliveries_event ON partner_webhook_deliveries (event_id);

-- 택배사에 등록된 송장. 배송 완료 시각을 택배사가 따로 정하지 않았으면 비어 있다(기본 일정대로 흐른다).
CREATE TABLE partner_parcels (
  tracking_no   TEXT PRIMARY KEY,
  courier_code  TEXT NOT NULL,
  order_number  TEXT NOT NULL,
  registered_at TEXT NOT NULL,
  delivered_at  TEXT
);
CREATE INDEX partner_parcels_registered ON partner_parcels (registered_at);

-- 알림 채널 발신함: 알림톡 · 문자 · 운영 알림
CREATE TABLE partner_messages (
  id             INTEGER PRIMARY KEY,
  -- alimtalk, sms, ops
  channel        TEXT    NOT NULL,
  recipient      TEXT    NOT NULL,
  template       TEXT    NOT NULL,
  body           TEXT    NOT NULL,
  -- sent, failed
  result         TEXT    NOT NULL,
  failure_reason TEXT,
  sender         TEXT    NOT NULL,
  created_at     TEXT    NOT NULL
);
CREATE INDEX partner_messages_channel ON partner_messages (channel, id);

-- 그랩마켓 쪽: 주문 결제가 어느 결제사 거래인지(포인트로만 낸 주문은 비어 있다)와 받은 결제사 웹훅
ALTER TABLE order_payments ADD COLUMN pg_payment_id TEXT;
-- 환불을 낸 수단대로 나눠 적는다: refunded_amount는 카드(결제사 취소), refunded_points는 포인트로 되돌린 몫.
ALTER TABLE order_payments ADD COLUMN refunded_points INTEGER NOT NULL DEFAULT 0;
CREATE INDEX order_payments_pg ON order_payments (pg_payment_id);

CREATE TABLE payment_webhook_receipts (
  event_id    TEXT PRIMARY KEY,
  payment_id  TEXT NOT NULL,
  type        TEXT NOT NULL,
  amount      INTEGER NOT NULL,
  received_at TEXT NOT NULL
);
CREATE INDEX payment_webhook_receipts_payment ON payment_webhook_receipts (payment_id);
