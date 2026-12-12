// MCP 도구가 부르는 일. 상담원 화면과 같은 고객센터 서비스를 같은 DB 위에 조립해 쓴다.
// 답변 보내기는 없다: 초안까지만 저장하고, 보내는 것은 상담원이 화면에서 한다.
import type { InquiryCategory } from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import type { Clock } from "@grabmarket/shared";
import { composeServices } from "../../../apps/api/src/composition.ts";
import type { SupportService } from "../../../apps/api/src/support/application/support-service.ts";
import type { InquiryStatus } from "../../../apps/api/src/support/domain/inquiry.ts";
import type { SessionUser } from "../../../apps/api/src/shared/domain/session-user.ts";

/** 한 번에 돌려주는 새 문의 수. 더 있으면 truncated가 true다. */
export const MAX_INQUIRIES = 10;

export interface NewInquiryItem {
  id: number;
  category: InquiryCategory;
  title: string;
  body: string;
  customerName: string;
  orderNumber: string | null;
  createdAt: string;
}

export interface NewInquiries {
  /** 아직 아무도 잡지 않은 새 문의 전체 수 */
  total: number;
  items: NewInquiryItem[];
  truncated: boolean;
}

export interface SavedDraft {
  inquiryId: number;
  status: InquiryStatus;
  draftAnswer: string | null;
}

export class InquiryTools {
  readonly #support: SupportService;
  readonly #agent: SessionUser;

  constructor(db: Database, clock: Clock) {
    this.#support = composeServices({ db, clock }).support;
    const agent = db.prepare("SELECT id, email, name, role, phone, address FROM users WHERE role = 'agent' ORDER BY id LIMIT 1").get() as SessionUser | undefined;
    if (agent === undefined) throw new Error("상담원 계정이 없습니다. npm run db:reset으로 시드를 다시 채워 주세요.");
    this.#agent = agent;
  }

  /** 새 문의(아무도 잡지 않음)를 최근 것부터 MAX_INQUIRIES개까지 본문과 함께 돌려준다. */
  listNew(): NewInquiries {
    const page = this.#support.inbox(this.#agent, { status: "new", category: null, assignee: "all", text: null, page: 1 });
    const items = page.rows.slice(0, MAX_INQUIRIES).map((row) => {
      const { inquiry } = this.#support.detail(row.id);
      return { id: row.id, category: row.category, title: row.title, body: inquiry.body, customerName: row.customerName, orderNumber: row.orderNumber, createdAt: row.createdAt.toISOString() };
    });
    return { total: page.total, items, truncated: page.total > items.length };
  }

  /** 답변 초안을 저장한다. 문의는 상담원 계정에 배정되고 답변 중이 된다. 고객에게는 아무것도 가지 않는다. */
  saveDraft(inquiryId: number, body: string): SavedDraft {
    const { inquiry } = this.#support.saveDraft(this.#agent, inquiryId, body);
    return { inquiryId: inquiry.id, status: inquiry.status, draftAnswer: inquiry.draftAnswer };
  }
}
