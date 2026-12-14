import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

const USER = { id: 2, email: "customer1@grabmarket.test", name: "김하늘", role: "customer", phone: null, address: null };
const HEAD = { imageUrl: "/images/products/p1.webp", productName: "제주 감귤 3kg", moreCount: 0, quantity: 2, shortOrderNumber: "GM-0021" };
const MOVING = { ...HEAD, orderId: 11, courierName: "한울택배(가상)", trackingNo: "HU-1", stepKey: "hub", stepText: "간선 상차", stepIndex: 2, stepCount: 6, arrivalText: "오늘 도착 예정" };
const ARRIVED = { ...MOVING, orderId: 12, productName: "LED 스탠드 기본형", moreCount: 1, stepIndex: 5, arrivalText: "11-13 08:26 도착" };
const WAITING = { ...HEAD, orderId: 13, status: "paid", shipByText: "11-17(화)까지 출고" };

describe("배송 조회", () => {
  it("줄마다 대표 상품 썸네일 · 이름 · 외 n건 · 수량이 보이고, 단계 막대는 배송 중 줄에만 있다", async () => {
    api.on("GET /api/auth/me", () => ({ json: { user: USER } }));
    api.on("GET /api/shipments/mine", () => ({ json: { moving: [MOVING], arrived: [ARRIVED], waiting: [WAITING] } }));
    renderApp("/shipments");

    const arrived = within((await screen.findByRole("heading", { name: "도착한 상품" })).closest("section") as HTMLElement);
    const arrivedRow = within(arrived.getByRole("link"));
    expect(arrivedRow.getByText("LED 스탠드 기본형")).toBeInTheDocument();
    expect(arrivedRow.getByText("외 1건")).toBeInTheDocument();
    expect(arrivedRow.getByText(/수량 2개/)).toBeInTheDocument();
    expect(arrivedRow.getByText("배송완료")).toBeInTheDocument();
    expect(arrivedRow.getByText("11-13 08:26 도착")).toBeInTheDocument();
    expect(arrived.queryByLabelText("간선 상차")).not.toBeInTheDocument();
    expect(arrived.getByRole("link").querySelector("img")).toHaveAttribute("src", "/images/products/p1.webp");

    const moving = within(screen.getByRole("heading", { name: /^배송 중/ }).closest("section") as HTMLElement);
    expect(moving.getByLabelText("간선 상차")).toBeInTheDocument();
    expect(moving.getByText("제주 감귤 3kg")).toBeInTheDocument();

    const waiting = within(screen.getByRole("heading", { name: /^출고 준비/ }).closest("section") as HTMLElement);
    expect(waiting.getByText("제주 감귤 3kg")).toBeInTheDocument();
    expect(waiting.getByText("11-17(화)까지 출고")).toBeInTheDocument();
  });
});
