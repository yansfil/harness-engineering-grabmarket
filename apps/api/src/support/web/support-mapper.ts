import {
  type AnswerInquiryResponse,
  type InboxResponse,
  type InquiryDetailResponse,
  type InquiryPhoto,
  type MyInquiry,
  type ReplyTemplatesResponse,
  ROUTES,
  type SupportMessage,
  buildPath,
} from "@grabmarket/contracts";
import type { AnswerResult, InboxPage, InquiryDetail } from "../application/support-service.ts";
import type { MessageRecord, ParcelRecord } from "../domain/customer-records.ts";
import type { Inquiry, ReplyTemplate } from "../domain/inquiry.ts";

function toPhotoDtos(photoIds: number[]): InquiryPhoto[] {
  return photoIds.map((id) => ({ id, url: buildPath(ROUTES.inquiryPhoto, { photoId: id }) }));
}

export function toMyInquiryDto(inquiry: Inquiry): MyInquiry {
  return {
    id: inquiry.id,
    category: inquiry.category,
    status: inquiry.status,
    title: inquiry.title,
    body: inquiry.body,
    order: inquiry.order,
    createdAt: inquiry.createdAt.toISOString(),
    photos: toPhotoDtos(inquiry.photoIds),
    answer: inquiry.answer === null ? null : { body: inquiry.answer.body, agentName: inquiry.answer.agentName, answeredAt: inquiry.answer.answeredAt.toISOString() },
  };
}

export function toInboxDto(page: InboxPage): InboxResponse {
  return {
    rows: page.rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    total: page.total,
    page: page.page,
    pageSize: page.pageSize,
    counts: page.counts,
  };
}

function toParcelDto(record: ParcelRecord): InquiryDetailResponse["parcels"][number] {
  const last = record.tracking.events.filter((event) => event.done).at(-1);
  return {
    trackingNo: record.parcel.trackingNo,
    courierName: record.tracking.courierName,
    delivered: record.tracking.delivered,
    lastEvent: last === undefined ? null : { title: last.title, at: last.at },
  };
}

/** 운영 알림은 사내 방으로 가므로 고객 번호 조회에 나오지 않는다. */
function toMessageDto(message: MessageRecord): SupportMessage {
  if (message.channel === "ops") throw new Error(`고객 번호로 찾은 발신함에 운영 알림 ${String(message.id)}이(가) 섞였습니다`);
  return {
    id: message.id,
    channel: message.channel,
    template: message.template,
    body: message.body,
    result: message.result,
    failureReason: message.failureReason,
    createdAt: message.createdAt.toISOString(),
  };
}

export function toDetailDto(detail: InquiryDetail): InquiryDetailResponse {
  const { inquiry, customer, order } = detail;
  return {
    inquiry: {
      id: inquiry.id,
      status: inquiry.status,
      category: inquiry.category,
      title: inquiry.title,
      body: inquiry.body,
      createdAt: inquiry.createdAt.toISOString(),
      photos: toPhotoDtos(inquiry.photoIds),
      assignee: inquiry.assignee,
      draftAnswer: inquiry.draftAnswer,
      answer:
        inquiry.answer === null
          ? null
          : {
              body: inquiry.answer.body,
              agentName: inquiry.answer.agentName,
              answeredAt: inquiry.answer.answeredAt.toISOString(),
              templateId: inquiry.answer.templateId,
              notification:
                inquiry.answer.notification === null
                  ? null
                  : { result: inquiry.answer.notification.result, failureReason: inquiry.answer.notification.failureReason, sentAt: inquiry.answer.notification.sentAt.toISOString() },
            },
    },
    customer: {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      joinedAt: customer.joinedAt.toISOString(),
      orderCount: customer.orderCount,
      inquiryCount: customer.inquiryCount,
    },
    order: order === null ? null : { ...order, createdAt: order.createdAt.toISOString() },
    recentOrders: detail.recentOrders.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    payments: detail.payments.map((payment) => ({
      id: payment.id,
      status: payment.status,
      amount: payment.amount,
      cancelledAmount: payment.cancelledAmount,
      cardLabel: payment.cardLabel,
      approvedAt: payment.approvedAt.toISOString(),
      webhookCount: payment.webhookCount,
    })),
    parcels: detail.parcels.map(toParcelDto),
    messages: detail.messages.map(toMessageDto),
  };
}

export function toAnswerDto(result: AnswerResult): AnswerInquiryResponse {
  return {
    ...toDetailDto(result.detail),
    repeated: result.repeated,
  };
}

export function toTemplatesDto(templates: ReplyTemplate[]): ReplyTemplatesResponse {
  return {
    templates: templates.map((template) => ({
      id: template.id,
      category: template.category,
      title: template.title,
      body: template.body,
      usedLast30Days: template.usedSince,
      updatedAt: template.updatedAt.toISOString(),
    })),
  };
}
