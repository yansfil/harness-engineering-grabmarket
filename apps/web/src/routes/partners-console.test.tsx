import type { PartnerPaymentDetailResponse, PartnerPaymentListResponse } from "@grabmarket/contracts";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

const PAYMENT = {
  id: "pay_9XQ4L2PZAB",
  orderNumber: "GM-20261123-0008",
  amount: 38_900,
  cancelledAmount: 0,
  status: "approved",
  cardLabel: "한울카드 ****-5571 · 일시불",
  approvedAt: "2026-11-22T23:41:19.204Z",
  webhookCount: 1,
} as const;

const LIST: PartnerPaymentListResponse = { payments: [PAYMENT], counts: { total: 1, approved: 1, partiallyCancelled: 0, cancelled: 0 }, truncated: false };

function detail(payment: PartnerPaymentDetailResponse["payment"], extraLogs: string[] = []): PartnerPaymentDetailResponse {
  return {
    payment,
    idempotencyKey: `order-${payment.orderNumber}`,
    cancels: [],
    logs: ["그랩마켓이 승인 요청 · 멱등 키 처음 봄", "카드사 승인", "웹훅 payment.approved 보냄", "그랩마켓 응답 200", ...extraLogs].map((message) => ({ message, at: payment.approvedAt })),
  };
}

describe("바깥 시스템 콘솔 /_partners", () => {
  it("개발 모드가 아니면 없는 경로로 보인다", async () => {
    renderApp("/_partners", {}, { devConsole: false });
    expect(await screen.findByRole("heading", { name: "페이지를 찾을 수 없어요" })).toBeInTheDocument();
    expect(api.requests.some((line) => line.startsWith("GET /_partners/api"))).toBe(false);
  });

  it("결제사 거래와 그 기록을 보이고, 결제 취소는 한 번 더 확인한 뒤 보낸다", async () => {
    api.on("GET /_partners/api/payments", () => ({ json: LIST }));
    api.on(`GET /_partners/api/payments/${PAYMENT.id}`, () => ({ json: detail(PAYMENT) }));
    api.on(`POST /_partners/api/payments/${PAYMENT.id}/cancel`, () => ({ json: detail({ ...PAYMENT, status: "cancelled", cancelledAmount: PAYMENT.amount, webhookCount: 2 }, ["전체 취소 38900원 · 결제사 콘솔에서 취소"]) }));
    renderApp("/_partners", {}, { devConsole: true });

    expect(await screen.findByText("바깥 시스템 콘솔")).toBeInTheDocument();
    const panel = (await screen.findByRole("heading", { name: PAYMENT.id })).closest("aside");
    if (!(panel instanceof HTMLElement)) throw new Error("거래 상세가 없습니다");
    expect(within(panel).getByText("카드사 승인")).toBeInTheDocument();
    expect(within(panel).getByText(`order-${PAYMENT.orderNumber}`)).toBeInTheDocument();

    await userEvent.click(within(panel).getByRole("button", { name: "결제 취소" }));
    expect(api.requests).not.toContain(`POST /_partners/api/payments/${PAYMENT.id}/cancel`);
    expect(within(panel).getByText(/되돌릴 수 없어요/)).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "결제 취소" }));

    expect(await within(panel).findByText("38,900원을 취소했어요")).toBeInTheDocument();
    expect(api.requests).toContain(`POST /_partners/api/payments/${PAYMENT.id}/cancel`);
    expect(within(panel).getByRole("button", { name: "취소됨" })).toBeDisabled();
  });
});
