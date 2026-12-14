-- 0006_reviews: 상품 리뷰, 리뷰 사진, 리뷰 신고
-- 이미 적용된 마이그레이션은 고치지 않는다. 바꿀 것이 생기면 다음 번호 파일을 새로 만든다.

-- 주문 줄(order_items)당 리뷰는 하나다. 상품 평점은 status = 'visible'인 줄만으로 읽을 때마다 계산한다.
CREATE TABLE reviews (
  id            INTEGER PRIMARY KEY,
  order_item_id INTEGER NOT NULL UNIQUE REFERENCES order_items (id),
  product_id    INTEGER NOT NULL REFERENCES products (id),
  customer_id   INTEGER NOT NULL REFERENCES users (id),
  rating        INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body          TEXT    NOT NULL,
  -- visible: 보임, hidden: 신고를 확인한 상담원·운영자가 가림(평점에서 빠지고 본문·사진은 나가지 않는다)
  status        TEXT    NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  hidden_by     INTEGER REFERENCES users (id),
  hidden_at     TEXT,
  created_at    TEXT    NOT NULL,
  CHECK ((status = 'hidden') = (hidden_at IS NOT NULL))
);
CREATE INDEX reviews_product_id ON reviews (product_id, status, created_at);
CREATE INDEX reviews_customer_id ON reviews (customer_id, created_at);

-- 사진 파일은 DB에 그대로 둔다. review_id가 NULL이면 올렸지만 아직 리뷰에 붙지 않은 사진이다(한 사람에 3장까지만 남는다).
CREATE TABLE review_photos (
  id           INTEGER PRIMARY KEY,
  review_id    INTEGER REFERENCES reviews (id) ON DELETE CASCADE,
  customer_id  INTEGER NOT NULL REFERENCES users (id),
  position     INTEGER NOT NULL DEFAULT 0,
  content_type TEXT    NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data         BLOB    NOT NULL,
  created_at   TEXT    NOT NULL
);
CREATE INDEX review_photos_review_id ON review_photos (review_id, position);
CREATE INDEX review_photos_pending ON review_photos (customer_id, created_at) WHERE review_id IS NULL;

-- 한 사람은 한 리뷰를 한 번만 신고한다.
CREATE TABLE review_reports (
  id          INTEGER PRIMARY KEY,
  review_id   INTEGER NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users (id),
  reason      TEXT    NOT NULL CHECK (reason IN ('spam', 'abuse', 'privacy', 'unrelated', 'other')),
  detail      TEXT,
  created_at  TEXT    NOT NULL,
  UNIQUE (review_id, reporter_id)
);
