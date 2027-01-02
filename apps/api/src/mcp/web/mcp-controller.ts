import {
  INQUIRY_PAGE_SIZE,
  MCP_PARCEL_LIMIT,
  MCP_PATH,
  MCP_SERVER_NAME,
  McpOpenInquiriesInputSchema,
  McpOpenInquiriesResultSchema,
  McpRefundStatusInputSchema,
  McpRefundStatusResultSchema,
  McpSentMessagesInputSchema,
  McpSentMessagesResultSchema,
  McpTrackParcelInputSchema,
  McpTrackParcelResultSchema,
  SUPPORT_MESSAGE_LIMIT,
} from "@grabmarket/contracts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { localhostHostValidation } from "@modelcontextprotocol/sdk/server/middleware/hostHeaderValidation.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { RequestHandler, Router } from "express";
import type { Controller } from "../../shared/web/controller.ts";
import type { CsDeskService } from "../application/cs-desk-service.ts";
import { toOpenInquiriesDto, toRefundStatusDto, toSentMessagesDto, toTrackParcelDto } from "./mcp-mapper.ts";

const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

/** Origin은 브라우저가 붙인다. 웹 페이지가 고객 기록을 읽지 못하게 막는다(MCP 클라이언트는 붙이지 않는다). */
const rejectBrowsers: RequestHandler = (req, res, next) => {
  if (req.headers.origin === undefined) {
    next();
    return;
  }
  res.status(403).json({ jsonrpc: "2.0", error: { code: -32000, message: "브라우저에서는 쓸 수 없습니다." }, id: null });
};

/**
 * 개발 모드 MCP endpoint(/mcp, Streamable HTTP). 로그인이 없으므로 조립 파일이 개발 모드에서만 등록한다.
 * 세션을 두지 않고 요청마다 서버와 transport를 만든다. 도구는 모두 읽기 전용이다.
 */
export class McpController implements Controller {
  readonly #desk: CsDeskService;

  constructor(desk: CsDeskService) {
    this.#desk = desk;
  }

  register(router: Router): void {
    router.post(MCP_PATH, localhostHostValidation(), rejectBrowsers, async (req, res) => {
      const server = this.#createServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => void server.close());
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    });

    // 세션이 없어 서버가 먼저 보내는 흐름(GET)과 세션 종료(DELETE)는 없다.
    router.all(MCP_PATH, (_req, res) => {
      res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "POST만 받습니다." }, id: null });
    });
  }

  #createServer(): McpServer {
    const server = new McpServer({ name: MCP_SERVER_NAME, version: "1.0.0" });

    server.registerTool(
      "open_inquiries",
      {
        title: "열린 고객 문의",
        description: `아직 답변이 끝나지 않은 1:1 문의(새 문의 · 답변 중)를 봅니다. 아침에 처리할 문의를 훑거나, 특정 문의의 본문 · 주문 번호 · 주문 상태를 확인할 때 먼저 부르세요. 새 문의가 먼저, 같은 상태 안에서는 최신순입니다. 한 번에 최대 ${String(INQUIRY_PAGE_SIZE)}건이고 시각은 UTC입니다.`,
        inputSchema: McpOpenInquiriesInputSchema.shape,
        outputSchema: McpOpenInquiriesResultSchema.shape,
        annotations: READ_ONLY,
      },
      ({ page }) => result(toOpenInquiriesDto(this.#desk.openInquiries(page))),
    );

    server.registerTool(
      "track_parcel",
      {
        title: "택배 조회",
        description: `주문 번호로 송장 번호와 지금 배송 상태를 봅니다. "택배가 어디 있나요", "언제 오나요", "받지 못했어요" 같은 배송 문의를 확인할 때 부르세요. parcels가 비어 있으면 그 주문 번호로 등록된 송장이 없는 것입니다(발송 전이거나 주문 번호가 틀림). 한 번에 최대 ${String(MCP_PARCEL_LIMIT)}건이고 시각은 UTC입니다.`,
        inputSchema: McpTrackParcelInputSchema.shape,
        outputSchema: McpTrackParcelResultSchema.shape,
        annotations: READ_ONLY,
      },
      ({ orderNumber }) => result(toTrackParcelDto(orderNumber, this.#desk.parcels(orderNumber))),
    );

    server.registerTool(
      "sent_messages",
      {
        title: "보낸 알림 내역",
        description: `문의한 고객에게 보낸 알림톡 · 문자와 성공 · 실패(실패 이유)를 봅니다. "안내를 못 받았어요" 같은 문의를 확인하거나, 답하기 전에 이미 무엇을 안내했는지 볼 때 부르세요. 그 문의만이 아니라 그 고객 번호로 보낸 것 전체에서 최신순 최대 ${String(SUPPORT_MESSAGE_LIMIT)}건이고 시각은 UTC입니다. 알림을 보내지는 않습니다.`,
        inputSchema: McpSentMessagesInputSchema.shape,
        outputSchema: McpSentMessagesResultSchema.shape,
        annotations: READ_ONLY,
      },
      ({ inquiryId }) => result(toSentMessagesDto(inquiryId, this.#desk.sentMessages(inquiryId))),
    );

    server.registerTool(
      "refund_status",
      {
        title: "결제 · 환불 · 포인트 조회",
        description:
          "문의에 걸린 주문의 결제 금액(카드로 낸 금액 paidAmount, 포인트로 낸 금액 pointUsed, 쿠폰 할인, 배송비)과 지금까지 환불된 금액 합(refundedTotal, 카드와 포인트를 합한 값), 결제사의 카드 결제 상태와 실제로 취소된 카드 금액(cardPayments.cancelledAmount), 고객의 지금 포인트 잔액과 그 주문에 걸린 포인트 내역(사용 · 적립 · 환불 · 회수)을 봅니다. 환불을 처리한 뒤 돈과 포인트가 맞게 움직였는지 확인하거나 환불 문의에 답하기 전에 부르세요. 읽기만 하고 아무것도 바꾸지 않습니다. 시각은 UTC입니다.",
        inputSchema: McpRefundStatusInputSchema.shape,
        outputSchema: McpRefundStatusResultSchema.shape,
        annotations: READ_ONLY,
      },
      ({ inquiryId }) => result(toRefundStatusDto(inquiryId, this.#desk.refundStatus(inquiryId))),
    );

    return server;
  }
}

function result<T extends Record<string, unknown>>(data: T): { content: { type: "text"; text: string }[]; structuredContent: T } {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
}
