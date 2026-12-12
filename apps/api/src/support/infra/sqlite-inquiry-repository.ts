import type { Database } from "@grabmarket/db";
import type { PhotoType } from "../../shared/domain/image.ts";
import { maskName } from "../../shared/domain/mask-name.ts";
import { likeContains, selectAll } from "../../shared/infra/rows.ts";
import type {
  AnswerNotification,
  InboxFilter,
  InboxRow,
  Inquiry,
  InquiryCategory,
  InquiryCounts,
  InquiryRepository,
  InquiryStatus,
  NewInquiry,
  NewInquiryPhoto,
  ReplyTemplate,
  StoredInquiryPhoto,
} from "../domain/inquiry.ts";

interface InquiryRow {
  id: number;
  customer_id: number;
  idempotency_key: string;
  category: InquiryCategory;
  status: InquiryStatus;
  title: string;
  body: string;
  order_id: number | null;
  order_number: string | null;
  created_at: string;
  assignee_id: number | null;
  assignee_name: string | null;
  draft_answer: string | null;
  answer_body: string | null;
  answer_template_id: number | null;
  answered_at: string | null;
  answered_by_name: string | null;
  answer_message_id: number | null;
  message_result: "sent" | "failed" | null;
  message_failure_reason: string | null;
  message_created_at: string | null;
}

const INQUIRY_SELECT = `
  SELECT q.id, q.customer_id, q.idempotency_key, q.category, q.status, q.title, q.body, q.order_id, o.order_number, q.created_at,
         q.assignee_id, a.name AS assignee_name, q.draft_answer, q.answer_body, q.answer_template_id, q.answered_at, b.name AS answered_by_name,
         q.answer_message_id, m.result AS message_result, m.failure_reason AS message_failure_reason, m.created_at AS message_created_at
    FROM support_inquiries q
    LEFT JOIN orders o ON o.id = q.order_id
    LEFT JOIN users a ON a.id = q.assignee_id
    LEFT JOIN users b ON b.id = q.answered_by
    LEFT JOIN partner_messages m ON m.id = q.answer_message_id`;

/** 분류 화면 순서. 템플릿 목록도 이 순서로 묶인다. */
const CATEGORY_ORDER = "CASE category WHEN 'delivery' THEN 1 WHEN 'return_refund' THEN 2 WHEN 'order_payment' THEN 3 WHEN 'product' THEN 4 ELSE 5 END";

function toNotification(row: InquiryRow): AnswerNotification | null {
  if (row.answer_message_id === null) return null;
  if (row.message_result === null || row.message_created_at === null) throw new Error(`문의 ${String(row.id)}의 답변 알림 ${String(row.answer_message_id)}이(가) 발신함에 없습니다`);
  return { result: row.message_result, failureReason: row.message_failure_reason, sentAt: new Date(row.message_created_at) };
}

function toInquiry(row: InquiryRow, photoIds: number[]): Inquiry {
  const answer =
    row.status === "answered"
      ? (() => {
          if (row.answer_body === null || row.answered_at === null || row.answered_by_name === null) throw new Error(`답변 완료 문의 ${String(row.id)}에 답변 기록이 없습니다`);
          return { body: row.answer_body, agentName: row.answered_by_name, answeredAt: new Date(row.answered_at), templateId: row.answer_template_id, notification: toNotification(row) };
        })()
      : null;
  return {
    id: row.id,
    customerId: row.customer_id,
    idempotencyKey: row.idempotency_key,
    category: row.category,
    status: row.status,
    title: row.title,
    body: row.body,
    order: row.order_id === null || row.order_number === null ? null : { id: row.order_id, orderNumber: row.order_number },
    createdAt: new Date(row.created_at),
    photoIds,
    assignee: row.assignee_id === null || row.assignee_name === null ? null : { id: row.assignee_id, name: row.assignee_name },
    draftAnswer: row.draft_answer,
    answer,
  };
}

export class SqliteInquiryRepository implements InquiryRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  insert(inquiry: NewInquiry): number {
    const at = inquiry.createdAt.toISOString();
    const result = this.#db
      .prepare(
        "INSERT INTO support_inquiries (customer_id, idempotency_key, order_id, category, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(inquiry.customerId, inquiry.idempotencyKey, inquiry.orderId, inquiry.category, inquiry.title, inquiry.body, at, at);
    return Number(result.lastInsertRowid);
  }

  insertPhoto(photo: NewInquiryPhoto): number {
    const result = this.#db
      .prepare("INSERT INTO support_inquiry_photos (customer_id, content_type, data, created_at) VALUES (?, ?, ?, ?)")
      .run(photo.customerId, photo.contentType, photo.data, photo.createdAt.toISOString());
    return Number(result.lastInsertRowid);
  }

  countPendingPhotos(customerId: number): number {
    return selectAll<{ n: number }>(this.#db, "SELECT COUNT(*) AS n FROM support_inquiry_photos WHERE customer_id = ? AND inquiry_id IS NULL", customerId)[0]?.n ?? 0;
  }

  dropPendingPhotosBefore(customerId: number, before: Date): void {
    this.#db.prepare("DELETE FROM support_inquiry_photos WHERE customer_id = ? AND inquiry_id IS NULL AND created_at < ?").run(customerId, before.toISOString());
  }

  deletePendingPhoto(customerId: number, photoId: number): boolean {
    return Number(this.#db.prepare("DELETE FROM support_inquiry_photos WHERE id = ? AND customer_id = ? AND inquiry_id IS NULL").run(photoId, customerId).changes) === 1;
  }

  attachPhotos(customerId: number, inquiryId: number, photoIds: number[]): boolean {
    const attach = this.#db.prepare("UPDATE support_inquiry_photos SET inquiry_id = ?, position = ? WHERE id = ? AND customer_id = ? AND inquiry_id IS NULL");
    return photoIds.every((photoId, position) => Number(attach.run(inquiryId, position, photoId, customerId).changes) === 1);
  }

  findPhoto(photoId: number): StoredInquiryPhoto | undefined {
    const row = selectAll<{ id: number; customer_id: number; content_type: PhotoType; data: Uint8Array; inquiry_id: number | null }>(
      this.#db,
      "SELECT id, customer_id, content_type, data, inquiry_id FROM support_inquiry_photos WHERE id = ?",
      photoId,
    )[0];
    return row === undefined ? undefined : { id: row.id, customerId: row.customer_id, contentType: row.content_type, data: row.data, inquiryId: row.inquiry_id };
  }

  find(inquiryId: number): Inquiry | undefined {
    const row = selectAll<InquiryRow>(this.#db, `${INQUIRY_SELECT} WHERE q.id = ?`, inquiryId)[0];
    return row === undefined ? undefined : toInquiry(row, this.#photoIds([row.id]).get(row.id) ?? []);
  }

  findByIdempotencyKey(customerId: number, idempotencyKey: string): Inquiry | undefined {
    const row = selectAll<InquiryRow>(this.#db, `${INQUIRY_SELECT} WHERE q.customer_id = ? AND q.idempotency_key = ?`, customerId, idempotencyKey)[0];
    return row === undefined ? undefined : toInquiry(row, this.#photoIds([row.id]).get(row.id) ?? []);
  }

  listOfCustomer(customerId: number): Inquiry[] {
    const rows = selectAll<InquiryRow>(this.#db, `${INQUIRY_SELECT} WHERE q.customer_id = ? ORDER BY q.created_at DESC, q.id DESC`, customerId);
    const photos = this.#photoIds(rows.map((row) => row.id));
    return rows.map((row) => toInquiry(row, photos.get(row.id) ?? []));
  }

  countOfCustomer(customerId: number): number {
    return selectAll<{ n: number }>(this.#db, "SELECT COUNT(*) AS n FROM support_inquiries WHERE customer_id = ?", customerId)[0]?.n ?? 0;
  }

  search(filter: InboxFilter): { total: number; rows: InboxRow[] } {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (filter.status !== null) {
      where.push("q.status = ?");
      params.push(filter.status);
    }
    if (filter.category !== null) {
      where.push("q.category = ?");
      params.push(filter.category);
    }
    if (filter.assignee?.kind === "me") {
      where.push("q.assignee_id = ?");
      params.push(filter.assignee.userId);
    } else if (filter.assignee?.kind === "none") {
      where.push("q.assignee_id IS NULL");
    }
    if (filter.text !== null) {
      where.push("(o.order_number LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')");
      params.push(likeContains(filter.text), likeContains(filter.text));
    }
    const from = `FROM support_inquiries q
      JOIN users c ON c.id = q.customer_id
      LEFT JOIN orders o ON o.id = q.order_id
      LEFT JOIN users a ON a.id = q.assignee_id
      ${where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`}`;
    const total = selectAll<{ n: number }>(this.#db, `SELECT COUNT(*) AS n ${from}`, ...params)[0]?.n ?? 0;
    // 새 문의가 맨 위, 그다음 답변 중, 답변 완료. 같은 상태 안에서는 받은 최신순
    const rows = selectAll<{
      id: number;
      status: InquiryStatus;
      category: InquiryCategory;
      title: string;
      customer_name: string;
      order_number: string | null;
      created_at: string;
      assignee_name: string | null;
    }>(
      this.#db,
      `SELECT q.id, q.status, q.category, q.title, c.name AS customer_name, o.order_number, q.created_at, a.name AS assignee_name
       ${from}
       ORDER BY CASE q.status WHEN 'new' THEN 0 WHEN 'working' THEN 1 ELSE 2 END, q.created_at DESC, q.id DESC
       LIMIT ? OFFSET ?`,
      ...params,
      filter.limit,
      filter.offset,
    );
    return {
      total,
      rows: rows.map((row) => ({
        id: row.id,
        status: row.status,
        category: row.category,
        title: row.title,
        customerName: maskName(row.customer_name),
        orderNumber: row.order_number,
        createdAt: new Date(row.created_at),
        assigneeName: row.assignee_name,
      })),
    };
  }

  counts(): InquiryCounts {
    const rows = selectAll<{ status: InquiryStatus; n: number }>(this.#db, "SELECT status, COUNT(*) AS n FROM support_inquiries GROUP BY status");
    const of = (status: InquiryStatus): number => rows.find((row) => row.status === status)?.n ?? 0;
    const counts = { new: of("new"), working: of("working"), answered: of("answered") };
    return { all: counts.new + counts.working + counts.answered, ...counts };
  }

  saveAssignee(inquiryId: number, assigneeId: number, status: InquiryStatus, at: Date): void {
    this.#db.prepare("UPDATE support_inquiries SET assignee_id = ?, status = ?, updated_at = ? WHERE id = ?").run(assigneeId, status, at.toISOString(), inquiryId);
  }

  saveDraft(inquiryId: number, draft: string | null, at: Date): void {
    this.#db.prepare("UPDATE support_inquiries SET draft_answer = ?, updated_at = ? WHERE id = ?").run(draft, at.toISOString(), inquiryId);
  }

  saveAnswer(inquiryId: number, answer: { body: string; templateId: number | null; agentId: number; at: Date; messageId: number | null }): void {
    const at = answer.at.toISOString();
    this.#db
      .prepare(
        `UPDATE support_inquiries
            SET status = 'answered', assignee_id = COALESCE(assignee_id, ?), draft_answer = NULL,
                answer_body = ?, answer_template_id = ?, answered_by = ?, answered_at = ?, answer_message_id = ?, updated_at = ?
          WHERE id = ?`,
      )
      .run(answer.agentId, answer.body, answer.templateId, answer.agentId, at, answer.messageId, at, inquiryId);
  }

  templateExists(templateId: number): boolean {
    return selectAll(this.#db, "SELECT 1 FROM support_reply_templates WHERE id = ?", templateId).length > 0;
  }

  listTemplates(since: Date): ReplyTemplate[] {
    return selectAll<{ id: number; category: InquiryCategory; title: string; body: string; used: number; updated_at: string }>(
      this.#db,
      `SELECT t.id, t.category, t.title, t.body, t.updated_at,
              (SELECT COUNT(*) FROM support_inquiries q WHERE q.answer_template_id = t.id AND q.answered_at >= ?) AS used
         FROM support_reply_templates t
        ORDER BY ${CATEGORY_ORDER}, t.sort_order, t.id`,
      since.toISOString(),
    ).map((row) => ({ id: row.id, category: row.category, title: row.title, body: row.body, usedSince: row.used, updatedAt: new Date(row.updated_at) }));
  }

  /** 문의마다 붙은 사진 번호를 사진 순서대로 */
  #photoIds(inquiryIds: number[]): Map<number, number[]> {
    const grouped = new Map<number, number[]>();
    if (inquiryIds.length === 0) return grouped;
    const rows = selectAll<{ id: number; inquiry_id: number }>(
      this.#db,
      `SELECT id, inquiry_id FROM support_inquiry_photos WHERE inquiry_id IN (${inquiryIds.map(() => "?").join(", ")}) ORDER BY inquiry_id, position, id`,
      ...inquiryIds,
    );
    for (const row of rows) grouped.set(row.inquiry_id, [...(grouped.get(row.inquiry_id) ?? []), row.id]);
    return grouped;
  }
}
