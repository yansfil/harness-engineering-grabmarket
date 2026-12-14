// 고객센터: 1:1 문의와 답변, 답변 템플릿. 상태는 new 새 문의 → working 답변 중 → answered 답변 완료로만 간다.
import { DomainError } from "../../shared/domain/domain-error.ts";
import type { PhotoType } from "../../shared/domain/image.ts";

export type InquiryCategory = "order_payment" | "delivery" | "return_refund" | "product" | "other";
export type InquiryStatus = "new" | "working" | "answered";

/** 답변이 고객에게 보낸 알림톡의 결과 */
export interface AnswerNotification {
  result: "sent" | "failed";
  failureReason: string | null;
  sentAt: Date;
}

export interface InquiryAnswer {
  body: string;
  agentName: string;
  answeredAt: Date;
  templateId: number | null;
  /** 고객 번호가 없어 보내지 않았으면 null */
  notification: AnswerNotification | null;
}

export interface Inquiry {
  id: number;
  customerId: number;
  idempotencyKey: string;
  category: InquiryCategory;
  status: InquiryStatus;
  title: string;
  body: string;
  order: { id: number; orderNumber: string } | null;
  createdAt: Date;
  /** 붙인 사진 번호, 올린 순서대로 */
  photoIds: number[];
  assignee: { id: number; name: string } | null;
  draftAnswer: string | null;
  answer: InquiryAnswer | null;
}

export interface NewInquiry {
  customerId: number;
  idempotencyKey: string;
  category: InquiryCategory;
  orderId: number | null;
  title: string;
  body: string;
  /** 먼저 올린 내 사진 번호 */
  photoIds: number[];
  createdAt: Date;
}

/** 문의에 붙이려고 올린 사진 */
export interface NewInquiryPhoto {
  customerId: number;
  contentType: PhotoType;
  data: Uint8Array;
  createdAt: Date;
}

export interface StoredInquiryPhoto {
  id: number;
  customerId: number;
  contentType: PhotoType;
  data: Uint8Array;
  /** 아직 문의에 붙지 않았으면 null */
  inquiryId: number | null;
}

/** 같은 멱등 키로 다시 온 문의가 처음 문의와 같은 내용인지 */
export function isSameInquiry(existing: Inquiry, request: Omit<NewInquiry, "customerId" | "createdAt">): boolean {
  return (
    existing.category === request.category &&
    (existing.order?.id ?? null) === request.orderId &&
    existing.title === request.title &&
    existing.body === request.body &&
    existing.photoIds.length === request.photoIds.length &&
    existing.photoIds.every((id, index) => id === request.photoIds[index])
  );
}

/** 상담원이 맡으면 답변 중이 된다. 이미 답한 문의는 그대로 둔다. */
export function statusAfterAssign(current: InquiryStatus): InquiryStatus {
  return current === "answered" ? "answered" : "working";
}

/** 답한 문의에는 쓰다 만 답변을 저장할 수 없다. */
export function assertDraftable(inquiry: Inquiry): void {
  if (inquiry.status === "answered") throw new DomainError("INQUIRY_ALREADY_ANSWERED", "이미 답변한 문의예요.");
}

/**
 * 답변을 남겨도 되는지. 이미 같은 본문으로 답했으면 "repeat"(다시 보내지 않고 처음 결과를 돌려준다),
 * 다른 본문으로 답했으면 409.
 */
export function answerDecision(inquiry: Inquiry, body: string): "answer" | "repeat" {
  if (inquiry.answer === null) return "answer";
  if (inquiry.answer.body === body) return "repeat";
  throw new DomainError("INQUIRY_ALREADY_ANSWERED", "이미 다른 답변을 보낸 문의예요. 문의를 다시 불러와 확인해 주세요.");
}

export interface InboxFilter {
  status: InquiryStatus | null;
  category: InquiryCategory | null;
  /** 이 상담원에게 배정된 것만(me), 미배정만(none), 모두(null) */
  assignee: { kind: "me"; userId: number } | { kind: "none" } | null;
  /** 주문번호나 고객 이름의 일부 */
  text: string | null;
  offset: number;
  limit: number;
}

export interface InboxRow {
  id: number;
  status: InquiryStatus;
  category: InquiryCategory;
  title: string;
  customerName: string;
  orderNumber: string | null;
  createdAt: Date;
  assigneeName: string | null;
}

export type InquiryCounts = Record<InquiryStatus | "all", number>;

export interface ReplyTemplate {
  id: number;
  category: InquiryCategory;
  title: string;
  body: string;
  usedSince: number;
  updatedAt: Date;
}

export interface InquiryRepository {
  insert(inquiry: NewInquiry): number;
  insertPhoto(photo: NewInquiryPhoto): number;
  /** 그 고객이 올리고 아직 붙지 않은 사진 수 */
  countPendingPhotos(customerId: number): number;
  /** before 이전에 올리고 붙지 않은 사진(쓰다 만 것)을 지운다 */
  dropPendingPhotosBefore(customerId: number, before: Date): void;
  /** 아직 붙지 않은 내 사진 한 장을 지운다. 없거나 이미 붙었으면 false */
  deletePendingPhoto(customerId: number, photoId: number): boolean;
  /** 그 고객이 올리고 아직 붙지 않은 사진만 붙는다. 하나라도 아니면 false */
  attachPhotos(customerId: number, inquiryId: number, photoIds: number[]): boolean;
  findPhoto(photoId: number): StoredInquiryPhoto | undefined;
  find(inquiryId: number): Inquiry | undefined;
  findByIdempotencyKey(customerId: number, idempotencyKey: string): Inquiry | undefined;
  listOfCustomer(customerId: number): Inquiry[];
  countOfCustomer(customerId: number): number;
  search(filter: InboxFilter): { total: number; rows: InboxRow[] };
  counts(): InquiryCounts;
  saveAssignee(inquiryId: number, assigneeId: number, status: InquiryStatus, at: Date): void;
  saveDraft(inquiryId: number, draft: string | null, at: Date): void;
  saveAnswer(inquiryId: number, answer: { body: string; templateId: number | null; agentId: number; at: Date; messageId: number | null }): void;
  templateExists(templateId: number): boolean;
  /** 분류 순서, 분류 안에서는 정한 순서. usedSince는 since 이후 그 템플릿으로 보낸 답변 수 */
  listTemplates(since: Date): ReplyTemplate[];
}

/** 문의에 붙기 전 사진은 이 시간이 지나면 쓰다 만 것으로 보고 지운다. 쓰는 중인 사진은 지우지 않는다. */
export const PENDING_PHOTO_TTL_MS = 60 * 60 * 1000;
/** 붙기 전 사진을 한 사람이 동시에 가질 수 있는 수(작성 창 세 개 몫). 넘으면 새 사진을 받지 않는다. */
export const PENDING_PHOTO_CAP = 9;

/** 템플릿을 고른 사용 수를 세는 기간 */
export const TEMPLATE_USAGE_DAYS = 30;
