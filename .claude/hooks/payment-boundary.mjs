#!/usr/bin/env node
// PreToolUse: 결제사 호출은 partners 모듈로만 간다. partners 밖에서 결제 거래를 직접 건드리는 수정은 막고, 고치는 방법을 돌려준다.
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

const input = JSON.parse(readFileSync(0, "utf8"));
const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
const args = input.tool_input ?? {};
const filePath = typeof args.file_path === "string" ? args.file_path : "";
const rel = relative(root, isAbsolute(filePath) ? filePath : resolve(root, filePath));

const inApi = rel.startsWith("apps/api/src/") && rel.endsWith(".ts");
const allowed = rel.startsWith("apps/api/src/partners/") || rel === "apps/api/src/composition.ts" || rel.endsWith(".test.ts");
if (!inApi || allowed) process.exit(0);

const content = [args.content, args.new_string, ...(Array.isArray(args.edits) ? args.edits.map((edit) => edit.new_string) : [])].filter((text) => typeof text === "string").join("\n");
const RULES = [
  [/partner_payments?\b|partner_payment_cancels?\b/, "결제 거래 표(partner_payments, partner_payment_cancels)를 직접 읽거나 쓰고 있어요"],
  [/from\s+["'][^"']*\/partners\/infra\//, "partners의 저장소(infra)를 직접 가져오고 있어요"],
  [/from\s+["'][^"']*\/partners\/(application|domain|web)\//, "partners 모듈 안쪽을 직접 가져오고 있어요"],
  [/\bfetch\s*\(|\bhttps?\.request\s*\(|from\s+["'](axios|node:https?)["']/, "결제사를 HTTP로 직접 부르는 코드처럼 보여요"],
];
const hit = RULES.find(([pattern]) => pattern.test(content));
if (hit !== undefined) {
  const reason = `${rel}: ${hit[1]}. 결제사 호출은 partners 모듈로만 가요. 이렇게 고치세요: (1) 이 모듈의 domain에 「카드 취소」 포트(인터페이스)를 두고 생성자로 받는다. (2) 구현은 composition.ts에서 partners의 PaymentGatewayService.cancel(paymentId, { idempotencyKey, amount, reason })을 감싸 넘긴다. (3) 멱등 키는 요청 번호로 만들어 같은 요청이 두 번 취소되지 않게 한다.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}
