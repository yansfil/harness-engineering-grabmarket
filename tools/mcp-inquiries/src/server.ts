// 고객 문의 MCP 서버(stdio). 도구는 둘뿐이다: list_new_inquiries, save_draft_answer.
// 답변을 고객에게 보내는 도구는 없다. 초안만 저장하고, 보내기는 상담원이 문의 상세 화면에서 한다.
// stdout은 프로토콜 전용이므로 로그는 stderr로만 쓴다.
import { ANSWER_BODY_MAX } from "@grabmarket/contracts";
import { type Database, openDatabase } from "@grabmarket/db";
import { systemClock } from "@grabmarket/shared";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadConfig } from "../../../apps/api/src/config.ts";
import { InquiryTools, MAX_INQUIRIES } from "./inquiry-tools.ts";

const { databasePath } = loadConfig();
let db: Database | undefined;
let tools: InquiryTools | undefined;

/** 처음 도구를 부를 때 연다. DB 파일이 아직 없어도 서버는 뜬다. */
function open(): InquiryTools {
  if (tools === undefined) {
    db = openDatabase(databasePath);
    tools = new InquiryTools(db, systemClock);
  }
  return tools;
}

function reply(run: () => unknown): { content: { type: "text"; text: string }[]; isError?: true } {
  try {
    return { content: [{ type: "text", text: JSON.stringify(run(), null, 2) }] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { content: [{ type: "text", text: `실패: ${message}` }], isError: true };
  }
}

const server = new McpServer({ name: "grabmarket-inquiries", version: "1.0.0" });

server.registerTool(
  "list_new_inquiries",
  { description: `아직 아무도 잡지 않은 새 1:1 문의를 최근 것부터 최대 ${String(MAX_INQUIRIES)}개, 본문과 함께 돌려준다. total은 새 문의 전체 수다.` },
  () => reply(() => open().listNew()),
);

server.registerTool(
  "save_draft_answer",
  {
    description: "문의에 답변 초안을 저장한다. 문의는 상담원 계정에 배정되고 답변 중이 된다. 고객에게는 아무것도 보내지 않는다. 이미 답한 문의는 거절된다.",
    inputSchema: {
      inquiryId: z.number().int().positive().describe("list_new_inquiries에 나온 문의 id"),
      body: z.string().trim().min(1).max(ANSWER_BODY_MAX).describe("답변 초안 본문"),
    },
  },
  ({ inquiryId, body }) => reply(() => open().saveDraft(inquiryId, body)),
);

function shutdown(): void {
  db?.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("end", shutdown);

await server.connect(new StdioServerTransport());
console.error(`그랩마켓 문의 MCP 서버: ${databasePath}`);
