import { ApiErrorResponseSchema } from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, givePoints, loginAs } from "./support/test-app.ts";

const CUSTOMER_A = 2;
const CUSTOMER_B = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

function addLedger(db: Database, userId: number, amount: number, createdAt: string): number {
  const result = db
    .prepare("INSERT INTO point_ledger (user_id, kind, amount, balance_after, order_id, memo, expires_at, expired, created_at) VALUES (?, 'admin', ?, ?, NULL, ?, NULL, 0, ?)")
    .run(userId, amount, 10_000, "테스트 " + createdAt, createdAt);
  return Number(result.lastInsertRowid);
}

/** 시계는 2026-11-14T03:00Z. 1개월 전 = 2026-10-14T03:00Z, 3개월 전 = 2026-08-14T03:00Z, 12개월 전 = 2025-11-14T03:00Z */
function seed(db: Database) {
  givePoints(db, CUSTOMER_A, 10_000);
  const ids = {
    lastWeek: addLedger(db, CUSTOMER_A, 100, "2026-11-07T00:00:00.000Z"),
    oneMonthEdge: addLedger(db, CUSTOMER_A, 200, "2026-10-14T03:00:00.000Z"),
    justBeforeOneMonth: addLedger(db, CUSTOMER_A, 300, "2026-10-14T02:59:59.999Z"),
    twoMonths: addLedger(db, CUSTOMER_A, 400, "2026-09-20T00:00:00.000Z"),
    sixMonths: addLedger(db, CUSTOMER_A, 500, "2026-05-01T00:00:00.000Z"),
    thirteenMonths: addLedger(db, CUSTOMER_A, 600, "2025-10-01T00:00:00.000Z"),
  };
  addLedger(db, CUSTOMER_B, 700, "2026-11-10T00:00:00.000Z");
  return ids;
}

async function history(customer: Awaited<ReturnType<typeof loginAs>>, query: string) {
  const response = await customer.get(`/api/points${query}`).expect(200);
  return response.body as { balance: number; history: { id: number }[] };
}

describe("내 포인트 내역 기간 필터", () => {
  it("고른 개월 수 안의 내 내역만 나오고, 잔액은 기간과 상관없다", async () => {
    const { app, db } = createTestApp();
    const ids = seed(db);
    const customer = await loginAs(app, ACCOUNT.customerA);

    const oneMonth = await history(customer, "?months=1");
    expect(oneMonth.history.map((h) => h.id)).toEqual([ids.lastWeek, ids.oneMonthEdge]);
    expect(oneMonth.balance).toBe(10_000);

    const threeMonths = await history(customer, "?months=3");
    expect(threeMonths.history.map((h) => h.id)).toEqual([ids.lastWeek, ids.oneMonthEdge, ids.justBeforeOneMonth, ids.twoMonths]);
    expect(threeMonths.balance).toBe(10_000);

    const twelveMonths = await history(customer, "?months=12");
    expect(twelveMonths.history.map((h) => h.id)).toEqual([ids.lastWeek, ids.oneMonthEdge, ids.justBeforeOneMonth, ids.twoMonths, ids.sixMonths]);
    expect(twelveMonths.balance).toBe(10_000);
  });

  it("기간을 주지 않으면 3개월로 본다", async () => {
    const { app, db } = createTestApp();
    const ids = seed(db);
    const customer = await loginAs(app, ACCOUNT.customerA);

    expect((await history(customer, "")).history.map((h) => h.id)).toEqual([ids.lastWeek, ids.oneMonthEdge, ids.justBeforeOneMonth, ids.twoMonths]);
  });

  it("기간 기준일은 주입된 시계를 따른다", async () => {
    const { app, db, clock } = createTestApp();
    const ids = seed(db);
    clock.advance(8 * DAY_MS); // 1개월 창이 2026-10-22T03:00Z부터가 된다
    const customer = await loginAs(app, ACCOUNT.customerA);

    expect((await history(customer, "?months=1")).history.map((h) => h.id)).toEqual([ids.lastWeek]);
  });

  it("기간 안에 내역이 없으면 빈 목록과 잔액을 준다", async () => {
    const { app, db } = createTestApp();
    givePoints(db, CUSTOMER_A, 5_000);
    addLedger(db, CUSTOMER_A, 600, "2025-10-01T00:00:00.000Z");
    const customer = await loginAs(app, ACCOUNT.customerA);

    expect(await history(customer, "?months=12")).toEqual({ balance: 5_000, history: [] });
  });

  it("1, 3, 12가 아닌 값은 400으로 거절한다", async () => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);

    for (const query of ["?months=0", "?months=2", "?months=6", "?months=24", "?months=-1", "?months=03", "?months=1.0", "?months=abc", "?months=", "?months=1&months=3", "?months=3'%20OR%201=1--"]) {
      const response = await customer.get(`/api/points${query}`).expect(400);
      expect(ApiErrorResponseSchema.parse(response.body).error.code).toBe("VALIDATION_FAILED");
    }
    await request(app).get("/api/points?months=3").expect(401);
  });
});
