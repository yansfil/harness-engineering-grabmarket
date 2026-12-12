import { existsSync } from "node:fs";
import path from "node:path";
import { fingerprintDatabase, openMemoryDatabase } from "@grabmarket/db";
import { FixedClock, systemClock } from "@grabmarket/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { REPO_ROOT } from "../config.ts";
import type { SessionUser } from "../shared/domain/session-user.ts";
import { composeServices } from "../composition.ts";
import { PRODUCT_STORIES } from "../catalog/infra/product-story-data.ts";
import { InquirySimulator, type SimulatedOrder } from "./inquiry-simulator.ts";
import { OrderSimulator } from "./order-simulator.ts";
import { Prng } from "./prng.ts";
import { SEED_PRODUCTS } from "./product-catalog.ts";
import { SEED_REVIEW_COUNT } from "./review-seed.ts";
import { SEED_INQUIRY_COUNT } from "./support-seed.ts";
import { resetAndSeedDatabase, SEED_BASE_DATE } from "./seed-database.ts";

const db = openMemoryDatabase();
let first: ReturnType<typeof fingerprintDatabase>;

describe("결정적 시드", () => {
  beforeAll(() => {
    resetAndSeedDatabase(db);
    first = fingerprintDatabase(db);
  }, 60_000);

  it("두 번 채워도 모든 행이 같고 규모는 계약대로다", () => {
    resetAndSeedDatabase(db);
    const second = fingerprintDatabase(db);

    expect(second.hash).toBe(first.hash);
    expect(second.rowCounts).toMatchObject({ users: 204, categories: 4, products: 120, inventory: 120, orders: 5000, support_inquiries: SEED_INQUIRY_COUNT, support_reply_templates: 8 });
  }, 60_000);

  it("품절·남은 수량 적음·안전재고 미만 상품이 섞여 있고 변형마다 다른 상품 이미지 120장이 레포에 있다", () => {
    const stock = db.prepare("SELECT SUM(quantity = 0) AS soldOut, SUM(quantity BETWEEN 1 AND 5) AS low, SUM(quantity > 5 AND quantity < safety_stock) AS belowSafety FROM inventory").get();
    expect(stock?.soldOut).toBeGreaterThan(0);
    expect(stock?.low).toBeGreaterThan(0);
    expect(stock?.belowSafety).toBeGreaterThan(0);

    const images = (db.prepare("SELECT DISTINCT image_path FROM products").all() as unknown as { image_path: string }[]).map((row) => row.image_path);
    expect(images).toHaveLength(120);
    expect(images.filter((image) => !existsSync(path.join(REPO_ROOT, "apps", "web", "public", image)))).toEqual([]);
  });

  it("기본 상품 40개 모두 상세 글이 있고 옵션 한 줄의 키가 카탈로그 옵션과 같다", () => {
    expect(PRODUCT_STORIES.map((story) => story.baseKey).sort()).toEqual(SEED_PRODUCTS.map((base) => base.key).sort());
    for (const base of SEED_PRODUCTS) {
      const story = PRODUCT_STORIES.find((candidate) => candidate.baseKey === base.key);
      expect(Object.keys(story?.variantNotes ?? {}).sort(), base.key).toEqual(base.variants.map(([option]) => option).sort());
      expect(story?.points, base.key).toHaveLength(3);
    }
  });

  it("상품 120개 모두 상세를 만들 수 있고 한 줄 소개(description)는 상세 글의 tagline이다", () => {
    const { catalog } = composeServices({ db, clock: systemClock });
    const rows = db.prepare("SELECT id, base_key, description FROM products ORDER BY id").all() as unknown as { id: number; base_key: string; description: string }[];
    expect(rows).toHaveLength(120);
    for (const row of rows) {
      const detail = catalog.getProduct(row.id);
      expect(detail.story.tagline, row.base_key).toBe(row.description);
      expect(detail.variants.length, row.base_key).toBeGreaterThanOrEqual(2);
    }
  });

  it("주문은 180일에 걸쳐 있고 같은 시각의 묶음이 있다", () => {
    const span = db.prepare("SELECT MIN(created_at) AS first, MAX(created_at) AS last FROM orders").get();
    expect(Date.parse(String(span?.last)) - Date.parse(String(span?.first))).toBeGreaterThan(170 * 24 * 3600 * 1000);
    const sameTime = db.prepare("SELECT COUNT(*) AS n FROM (SELECT created_at FROM orders GROUP BY created_at HAVING COUNT(*) > 1)").get();
    expect(sameTime?.n).toBeGreaterThan(0);
  });

  it("리뷰 3,000건은 배송 완료한 주문 줄에만 있고, 일부는 사진이 있거나 신고되거나 숨겨져 있으며, 로그인 고객에게 쓸 수 있는 줄이 남아 있다", () => {
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) AS n FROM reviews")).toBe(SEED_REVIEW_COUNT);
    expect(count("SELECT COUNT(*) AS n FROM reviews r JOIN order_items oi ON oi.id = r.order_item_id JOIN orders o ON o.id = oi.order_id WHERE o.status <> 'delivered' OR o.customer_id <> r.customer_id")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM reviews WHERE status = 'hidden'")).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM reviews r WHERE status = 'visible' AND EXISTS (SELECT 1 FROM review_reports x WHERE x.review_id = r.id)")).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM reviews r WHERE EXISTS (SELECT 1 FROM review_photos p WHERE p.review_id = r.id)")).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM review_photos WHERE review_id IS NULL")).toBe(0);

    // 쓸 수 있는 기간은 시계에 달려 있으므로 시드의 "오늘"에 맞춰 읽는다.
    const { reviews } = composeServices({ db, clock: new FixedClock(SEED_BASE_DATE) });
    const demo = { id: 2, email: "customer1@grabmarket.test", name: "김하늘", role: "customer" as const, phone: null, address: null };
    const mine = reviews.myReviews(demo);
    expect(mine.written.length).toBeGreaterThan(0);
    expect(mine.writable.length).toBeGreaterThan(0);
  });

  it("시드의 날짜가 지나도 로그인 고객이 리뷰를 써 볼 길이 남는다: 아직 배송 전인 주문을 운영자가 배송 완료로 넘기면 그 순간부터 쓸 수 있다", () => {
    const later = new FixedClock(new Date(SEED_BASE_DATE.getTime() + 400 * 24 * 3600 * 1000));
    const { reviews, adminOrders } = composeServices({ db, clock: later });
    for (const [id, email] of [[2, "customer1@grabmarket.test"], [3, "customer2@grabmarket.test"]] as const) {
      const demo = { id, email, name: "고객", role: "customer" as const, phone: null, address: null };
      expect(reviews.myReviews(demo).writable, `${email} 기존 줄은 기간이 지났다`).toHaveLength(0);
      const open = db.prepare("SELECT id, status FROM orders WHERE customer_id = ? AND status IN ('paid', 'preparing', 'shipping') ORDER BY id").all(id) as { id: number; status: string }[];
      const order = open[0];
      if (order === undefined) throw new Error(`${email}에게 배송 전 주문이 남아 있어야 한다`);
      const steps = ["preparing", "shipping", "delivered"] as const;
      for (const status of steps.slice(steps.findIndex((step) => step === order.status) + 1)) adminOrders.changeStatus(order.id, status);
      expect(reviews.myReviews(demo).writable.length, `${email} 배송 완료 뒤`).toBeGreaterThan(0);
    }
  });

  it("카드로 낸 주문마다 결제사 거래가 짝으로 있고, 최근 보낸 알림은 알림톡 발신 기록(끝자리 0은 실패, 대기열도 실패)으로 남는다", () => {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(one("SELECT COUNT(*) AS n FROM order_payments WHERE paid_amount > 0 AND pg_payment_id IS NULL")).toBe(0);
    expect(one("SELECT COUNT(*) AS n FROM partner_payments")).toBe(one("SELECT COUNT(*) AS n FROM order_payments WHERE paid_amount > 0"));

    const messages = db.prepare("SELECT recipient, body, result, failure_reason FROM partner_messages WHERE channel = 'alimtalk' AND sender LIKE 'notifications 모듈%'").all() as { recipient: string; body: string; result: string; failure_reason: string | null }[];
    const failed = messages.filter((message) => message.result === "failed");
    expect(messages.length).toBeGreaterThan(0);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((message) => message.recipient.endsWith("0") && message.failure_reason === "카카오톡 아님")).toBe(true);
    expect(messages.filter((message) => message.result === "sent").every((message) => !message.recipient.endsWith("0"))).toBe(true);
    expect(one("SELECT COUNT(*) AS n FROM notification_queue WHERE state = 'failed' AND last_error = '알림톡 실패: 카카오톡 아님'")).toBe(failed.length);
    expect(messages.filter((message) => message.body.includes("주문 GM-")).every((message) => /주문 GM-\d{8}-\d{4}/.test(message.body))).toBe(true);
  });

  it("문의는 상담원 계정 하나와 함께 대부분 답변됐고 일부는 대기 중이며, 답변마다 고객 번호로 알림톡이 남는다(끝자리 0은 실패)", () => {
    const one = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(db.prepare("SELECT email, name FROM users WHERE role = 'agent'").all()).toEqual([{ email: "agent@grabmarket.test", name: "박서윤" }]);
    const byStatus = Object.fromEntries((db.prepare("SELECT status, COUNT(*) AS n FROM support_inquiries GROUP BY status").all() as { status: string; n: number }[]).map((row) => [row.status, row.n]));
    expect(byStatus.answered).toBeGreaterThan(250);
    expect(byStatus.new).toBeGreaterThan(0);
    expect(byStatus.working).toBeGreaterThan(0);
    expect(one("SELECT COUNT(*) AS n FROM support_inquiries WHERE answer_template_id IS NOT NULL")).toBeGreaterThan(0);
    expect(one("SELECT COUNT(*) AS n FROM support_inquiries q JOIN orders o ON o.id = q.order_id WHERE o.customer_id <> q.customer_id OR o.created_at > q.created_at")).toBe(0);
    expect(one("SELECT COUNT(*) AS n FROM support_inquiries WHERE answered_at > ? OR created_at > ?".replaceAll("?", `'${SEED_BASE_DATE.toISOString()}'`))).toBe(0);

    const answers = db.prepare("SELECT recipient, result FROM partner_messages WHERE template = '문의 답변'").all() as { recipient: string; result: string }[];
    expect(answers.length).toBe(one("SELECT COUNT(*) AS n FROM support_inquiries q JOIN users u ON u.id = q.customer_id WHERE q.status = 'answered' AND u.phone IS NOT NULL"));
    expect(answers.every((message) => (message.result === "failed") === message.recipient.endsWith("0"))).toBe(true);
  });

  it("시뮬레이터가 부를 때마다 새 주문이 하나씩 늘고 재고 이력도 남는다", () => {
    const { orders, catalog } = composeServices({ db, clock: systemClock });
    const customers = [{ id: 2, email: "customer1@grabmarket.test", name: "김하늘", role: "customer" as const, phone: "010-1234-5678", address: "서울특별시 한울구 새벽로 12, 302호" }];
    const simulator = new OrderSimulator(orders, catalog, customers, new Prng(1), systemClock);
    const count = () => (db.prepare("SELECT COUNT(*) AS n FROM orders").get() as { n: number }).n;
    const movements = () => (db.prepare("SELECT COUNT(*) AS n FROM inventory_movements").get() as { n: number }).n;
    const [ordersBefore, movementsBefore] = [count(), movements()];

    simulator.placeOne();
    simulator.placeOne();

    expect(count()).toBe(ordersBefore + 2);
    expect(movements()).toBeGreaterThan(movementsBefore);
  });

  it("문의 시뮬레이터가 부를 때마다 새 문의가 하나씩 늘고 문의함에 새 문의로 들어간다", () => {
    const { support } = composeServices({ db, clock: systemClock });
    const customers = db.prepare("SELECT id, email, name, role, phone, address FROM users WHERE role = 'customer' ORDER BY id").all() as unknown as SessionUser[];
    const orders = db
      .prepare("SELECT o.id, o.customer_id AS customerId, o.status, (SELECT i.product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS firstItem FROM orders o")
      .all() as unknown as SimulatedOrder[];
    const simulator = new InquirySimulator(support, customers, orders, ["제주 감귤 3kg"], new Prng(1), systemClock);
    const newBefore = support.summary().newInquiries;

    const asked = [simulator.askOne(), simulator.askOne()];

    expect(asked.every((inquiry) => inquiry?.status === "new")).toBe(true);
    expect(support.summary().newInquiries).toBe(newBefore + 2);
    for (const inquiry of asked) {
      if (inquiry?.order != null) expect(orders.find((order) => order.id === inquiry.order?.id)?.customerId).toBe(inquiry.customerId);
    }
  });
});
