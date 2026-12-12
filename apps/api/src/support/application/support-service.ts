import { INQUIRY_PAGE_SIZE, SUPPORT_MESSAGE_LIMIT, SUPPORT_RECENT_ORDER_LIMIT } from "@grabmarket/contracts";
import type { Clock } from "@grabmarket/shared";
import type { UnitOfWork } from "../../shared/application/unit-of-work.ts";
import { DomainError, notFound } from "../../shared/domain/domain-error.ts";
import type { PhotoType } from "../../shared/domain/image.ts";
import { isStaff, type SessionUser } from "../../shared/domain/session-user.ts";
import {
  answerAlimtalk,
  type CustomerMessaging,
  type CustomerOrder,
  type CustomerOrderRow,
  type CustomerProfile,
  type CustomerRecords,
  type MessageRecord,
  type ParcelLookup,
  type ParcelRecord,
  type PaymentLookup,
  type PaymentRecord,
} from "../domain/customer-records.ts";
import {
  answerDecision,
  assertDraftable,
  type InboxFilter,
  type InboxRow,
  type Inquiry,
  type InquiryCategory,
  type InquiryCounts,
  type InquiryRepository,
  type InquiryStatus,
  isSameInquiry,
  PENDING_PHOTO_CAP,
  PENDING_PHOTO_TTL_MS,
  type ReplyTemplate,
  type StoredInquiryPhoto,
  statusAfterAssign,
  TEMPLATE_USAGE_DAYS,
} from "../domain/inquiry.ts";

export interface CreateInquiryInput {
  idempotencyKey: string;
  category: InquiryCategory;
  orderId: number | null;
  title: string;
  body: string;
  photoIds: number[];
}

export interface InboxRequest {
  status: InquiryStatus | null;
  category: InquiryCategory | null;
  assignee: "all" | "me" | "none";
  text: string | null;
  page: number;
}

export interface InboxPage {
  rows: InboxRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: InquiryCounts;
}

export interface InquiryDetail {
  inquiry: Inquiry;
  customer: CustomerProfile & { inquiryCount: number };
  order: CustomerOrder | null;
  recentOrders: CustomerOrderRow[];
  payments: PaymentRecord[];
  parcels: ParcelRecord[];
  messages: MessageRecord[];
}

export interface AnswerResult {
  detail: InquiryDetail;
  /** 이미 같은 본문으로 답한 문의에 다시 보낸 것이면 true. 알림은 다시 보내지 않았고, 처음 보낸 결과는 답변에 있다. */
  repeated: boolean;
}

export interface SupportPartners {
  payments: PaymentLookup;
  courier: ParcelLookup;
  messaging: CustomerMessaging;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 고객 1:1 문의와 상담원 문의함 · 문의 상세 · 답변 · 답변 템플릿. 권한(고객 · 상담원 · 운영자)은 web 계층이 먼저 거른다. */
export class SupportService {
  readonly #inquiries: InquiryRepository;
  readonly #records: CustomerRecords;
  readonly #partners: SupportPartners;
  readonly #uow: UnitOfWork;
  readonly #clock: Clock;

  constructor(inquiries: InquiryRepository, records: CustomerRecords, partners: SupportPartners, uow: UnitOfWork, clock: Clock) {
    this.#inquiries = inquiries;
    this.#records = records;
    this.#partners = partners;
    this.#uow = uow;
    this.#clock = clock;
  }

  // ---- 고객 ----

  /**
   * 사진 한 장을 올린다. 문의에 붙기 전 사진은 한 시간이 지나면 쓰다 만 것으로 보고 지운다.
   * 아직 쓰는 중일 수 있는 사진은 지우지 않으므로, 붙기 전 사진이 PENDING_PHOTO_CAP장이면 새 사진을 받지 않는다.
   */
  uploadPhoto(customer: SessionUser, photo: { contentType: PhotoType; data: Uint8Array }): number {
    return this.#uow.run(() => {
      const now = this.#clock.now();
      this.#inquiries.dropPendingPhotosBefore(customer.id, new Date(now.getTime() - PENDING_PHOTO_TTL_MS));
      if (this.#inquiries.countPendingPhotos(customer.id) >= PENDING_PHOTO_CAP) {
        throw new DomainError("VALIDATION_FAILED", "올려 둔 사진이 너무 많아요. 문의에 쓰지 않을 사진을 빼고 다시 시도해 주세요.");
      }
      return this.#inquiries.insertPhoto({ customerId: customer.id, ...photo, createdAt: now });
    });
  }

  /** 아직 문의에 붙지 않은 내 사진을 지운다(쓰기 창에서 사진을 뺄 때). */
  discardPhoto(customer: SessionUser, photoId: number): void {
    if (!this.#inquiries.deletePendingPhoto(customer.id, photoId)) throw notFound("사진");
  }

  /** 올린 사진은 올린 고객과 상담원 · 운영자만 본다. 문의에 붙지 않은 사진은 올린 고객만 본다. */
  photo(viewer: SessionUser, photoId: number): StoredInquiryPhoto {
    const photo = this.#inquiries.findPhoto(photoId);
    if (photo === undefined) throw notFound("사진");
    const owner = photo.customerId === viewer.id;
    if (!owner && !(isStaff(viewer) && photo.inquiryId !== null)) throw notFound("사진");
    return photo;
  }

  /** 문의를 남긴다. 관련 주문은 내 주문만 고를 수 있다. 같은 키로 같은 문의를 다시 보내면 처음 문의를 돌려준다. */
  ask(customer: SessionUser, input: CreateInquiryInput): { created: boolean; inquiry: Inquiry } {
    return this.#uow.run(() => {
      const existing = this.#inquiries.findByIdempotencyKey(customer.id, input.idempotencyKey);
      if (existing !== undefined) {
        if (!isSameInquiry(existing, input)) throw new DomainError("IDEMPOTENCY_KEY_REUSED", "같은 요청 번호로 다른 문의를 보냈어요. 화면을 새로 고쳐 다시 시도해 주세요.");
        return { created: false, inquiry: existing };
      }
      if (input.orderId !== null && this.#records.findOrderOf(customer.id, input.orderId) === undefined) throw notFound("주문");
      const id = this.#inquiries.insert({ ...input, customerId: customer.id, createdAt: this.#clock.now() });
      if (!this.#inquiries.attachPhotos(customer.id, id, input.photoIds)) throw notFound("사진");
      return { created: true, inquiry: this.#mustFind(id) };
    });
  }

  myInquiries(customer: SessionUser): Inquiry[] {
    return this.#inquiries.listOfCustomer(customer.id);
  }

  // ---- 상담원 · 운영자 ----

  summary(): { newInquiries: number } {
    return { newInquiries: this.#inquiries.counts().new };
  }

  inbox(staff: SessionUser, request: InboxRequest): InboxPage {
    const filter: InboxFilter = {
      status: request.status,
      category: request.category,
      assignee: request.assignee === "me" ? { kind: "me", userId: staff.id } : request.assignee === "none" ? { kind: "none" } : null,
      text: request.text === null || request.text === "" ? null : request.text,
      offset: (request.page - 1) * INQUIRY_PAGE_SIZE,
      limit: INQUIRY_PAGE_SIZE,
    };
    const { total, rows } = this.#inquiries.search(filter);
    return { rows, total, page: request.page, pageSize: INQUIRY_PAGE_SIZE, counts: this.#inquiries.counts() };
  }

  detail(inquiryId: number): InquiryDetail {
    return this.#detailOf(this.#mustFind(inquiryId));
  }

  /** 나에게 배정한다. 답한 문의는 그대로 둔다. */
  assign(staff: SessionUser, inquiryId: number): InquiryDetail {
    return this.#uow.run(() => {
      const inquiry = this.#mustFind(inquiryId);
      if (inquiry.status !== "answered") this.#inquiries.saveAssignee(inquiryId, staff.id, statusAfterAssign(inquiry.status), this.#clock.now());
      return this.detail(inquiryId);
    });
  }

  /** 쓰다 만 답변을 저장하고 나에게 배정해 답변 중으로 둔다. 빈 본문이면 저장한 답변을 지운다. */
  saveDraft(staff: SessionUser, inquiryId: number, body: string): InquiryDetail {
    return this.#uow.run(() => {
      const inquiry = this.#mustFind(inquiryId);
      assertDraftable(inquiry);
      const at = this.#clock.now();
      this.#inquiries.saveAssignee(inquiryId, staff.id, statusAfterAssign(inquiry.status), at);
      this.#inquiries.saveDraft(inquiryId, body.trim() === "" ? null : body, at);
      return this.detail(inquiryId);
    });
  }

  /**
   * 답변을 남기고 고객 번호로 알림톡을 보낸다(발신함에 남는다). 끝자리 0 번호는 알림톡이 실패하고, 실패도 그대로 남는다.
   * 같은 본문으로 다시 보내면 알림을 다시 보내지 않는다.
   */
  answer(staff: SessionUser, inquiryId: number, input: { body: string; templateId: number | null }): AnswerResult {
    return this.#uow.run(() => {
      const inquiry = this.#mustFind(inquiryId);
      if (answerDecision(inquiry, input.body) === "repeat") return { detail: this.#detailOf(inquiry), repeated: true };
      if (input.templateId !== null && !this.#inquiries.templateExists(input.templateId)) throw notFound("답변 템플릿");
      const customer = this.#mustFindCustomer(inquiry.customerId);
      const message = customer.phone === null ? null : this.#partners.messaging.send(answerAlimtalk(customer.phone, inquiry.title));
      this.#inquiries.saveAnswer(inquiryId, { body: input.body, templateId: input.templateId, agentId: staff.id, at: this.#clock.now(), messageId: message?.id ?? null });
      return { detail: this.detail(inquiryId), repeated: false };
    });
  }

  templates(): ReplyTemplate[] {
    return this.#inquiries.listTemplates(new Date(this.#clock.now().getTime() - TEMPLATE_USAGE_DAYS * DAY_MS));
  }

  #detailOf(inquiry: Inquiry): InquiryDetail {
    const customer = this.#mustFindCustomer(inquiry.customerId);
    const order = inquiry.order === null ? null : (this.#records.findOrderOf(customer.id, inquiry.order.id) ?? null);
    if (inquiry.order !== null && order === null) throw new Error(`문의 ${String(inquiry.id)}의 주문 ${String(inquiry.order.id)}이(가) 그 고객의 주문이 아닙니다`);
    return {
      inquiry,
      customer: { ...customer, inquiryCount: this.#inquiries.countOfCustomer(customer.id) },
      order,
      recentOrders: this.#records.recentOrders(customer.id, SUPPORT_RECENT_ORDER_LIMIT),
      payments: order === null ? [] : this.#partners.payments.forOrder(order.orderNumber),
      parcels: order === null ? [] : this.#partners.courier.forOrder(order.orderNumber),
      messages: customer.phone === null ? [] : this.#partners.messaging.sentTo(customer.phone, SUPPORT_MESSAGE_LIMIT),
    };
  }

  #mustFind(inquiryId: number): Inquiry {
    const inquiry = this.#inquiries.find(inquiryId);
    if (inquiry === undefined) throw notFound("문의");
    return inquiry;
  }

  #mustFindCustomer(customerId: number): CustomerProfile {
    const customer = this.#records.findCustomer(customerId);
    if (customer === undefined) throw new Error(`문의한 고객 ${String(customerId)}이(가) 없습니다`);
    return customer;
  }
}
