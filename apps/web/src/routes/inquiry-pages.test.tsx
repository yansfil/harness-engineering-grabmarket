import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "../test/fake-api.ts";
import { renderApp } from "../test/render-app.tsx";

const api = installFakeApi();

const USER = { id: 2, email: "customer1@grabmarket.test", name: "김서연", role: "customer", phone: null, address: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("1:1 문의 쓰기의 사진", () => {
  it("큰 사진을 줄이는 동안에는 문의를 보낼 수 없고, 줄이지 못하면 안내하고 다시 보낼 수 있다", async () => {
    api.on("GET /api/auth/me", () => ({ json: { user: USER } }));
    api.on("GET /api/my/inquiries", () => ({ json: { inquiries: [] } }));
    api.on("GET /api/orders", () => ({ json: { orders: [] } }));
    let sent: unknown;
    api.on("POST /api/my/inquiries", ({ body }) => {
      sent = body;
      return { status: 201, json: { inquiry: { id: 1, category: "other", status: "new", title: "", body: "", order: null, createdAt: "2026-11-23T00:00:00.000Z", photos: [], answer: null } } };
    });
    // 이미지 해독이 끝나기 전까지 줄이기가 진행 중인 상태를 만든다
    let failDecoding: (reason: unknown) => void = () => undefined;
    vi.stubGlobal(
      "createImageBitmap",
      () =>
        new Promise((_resolve, reject) => {
          failDecoding = reject;
        }),
    );
    renderApp("/inquiries/new");

    await userEvent.click(await screen.findByText("기타"));
    await userEvent.type(screen.getByRole("textbox", { name: "제목" }), "사진 확인");
    await userEvent.type(screen.getByRole("textbox", { name: "내용" }), "사진을 같이 올려요");
    const submit = screen.getByRole("button", { name: "문의 남기기" });
    expect(submit).toBeEnabled();

    const big = new File([new Uint8Array(3 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await userEvent.upload(screen.getByTestId("inquiry-photo-input"), big);
    await waitFor(() => {
      expect(submit).toBeDisabled();
    });
    await userEvent.click(submit);
    expect(sent).toBeUndefined();

    failDecoding(new Error("decode failed"));
    expect(await screen.findByText("사진이 너무 커요. 3MB 이하 사진을 골라 주세요.")).toBeInTheDocument();
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
  });
});
