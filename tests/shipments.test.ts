import { ROUTES, buildPath, OrderResponseSchema } from "@grabmarket/contracts";
import { describe, expect, it } from "vitest";
import { ACCOUNT, createTestApp, loginAs, orderBody, PRODUCT } from "./support/test-app.ts";

/** 이 응답은 계약 표 밖(예전 운영 기능)이라 스키마 대신 쓰는 모양만 적는다 */
type MyShipments = { moving: unknown[]; waiting: unknown[] };

describe("내 배송 조회", () => {
  it("출고 준비와 배송 중 줄마다 대표 상품 썸네일 · 이름 · 나머지 건수 · 수량 합계가 온다", async () => {
    const { app } = createTestApp();
    const customer = await loginAs(app, ACCOUNT.customerA);
    const admin = await loginAs(app, ACCOUNT.admin);
    const { order } = OrderResponseSchema.parse((await customer.post(ROUTES.orders).send(orderBody([{ productId: PRODUCT.tangerine, quantity: 2 }, { productId: PRODUCT.charger, quantity: 1 }])).expect(201)).body);

    const waiting = (await customer.get("/api/shipments/mine").expect(200)).body as MyShipments;
    expect(waiting.waiting).toEqual([expect.objectContaining({ orderId: order.id, productName: "제주 감귤 3kg", imageUrl: "/images/products/jeju-tangerine.webp", moreCount: 1, quantity: 3 })]);

    await admin.post(buildPath(ROUTES.adminOrderStatus, { orderId: order.id })).send({ status: "preparing" }).expect(200);
    await admin.post("/api/admin/shipments").send({ orderId: order.id, courierCode: "HU", trackingNo: "hu-5521-0087-4401" }).expect(201);

    const moving = (await customer.get("/api/shipments/mine").expect(200)).body as MyShipments;
    expect(moving.waiting).toEqual([]);
    expect(moving.moving).toEqual([expect.objectContaining({ orderId: order.id, productName: "제주 감귤 3kg", imageUrl: "/images/products/jeju-tangerine.webp", moreCount: 1, quantity: 3 })]);
  });
});
