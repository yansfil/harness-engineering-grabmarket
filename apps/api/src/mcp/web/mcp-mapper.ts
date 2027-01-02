import { type McpOpenInquiriesResult, type McpRefundStatusResult, type McpSentMessagesResult, type McpTrackParcelResult, ORDER_STATUS_LABELS } from "@grabmarket/contracts";
import type { ParcelView } from "../../partners/application/courier-service.ts";
import type { InquiryDetail } from "../../support/application/support-service.ts";
import type { OpenInquiries, RefundStatus } from "../application/cs-desk-service.ts";

export function toOpenInquiriesDto(open: OpenInquiries): McpOpenInquiriesResult {
  return {
    inquiries: open.inquiries.map(({ inquiry, order }) => ({
      inquiryId: inquiry.id,
      status: inquiry.status === "new" ? "새 문의" : "답변 중",
      createdAt: inquiry.createdAt.toISOString(),
      title: inquiry.title,
      body: inquiry.body,
      orderNumber: order?.orderNumber ?? null,
      orderStatus: order === null ? null : ORDER_STATUS_LABELS[order.status],
    })),
    totalOpen: open.totalOpen,
    nextPage: open.nextPage,
  };
}

export function toTrackParcelDto(orderNumber: string, found: { parcels: ParcelView[]; truncated: boolean }): McpTrackParcelResult {
  return {
    orderNumber,
    parcels: found.parcels.map(({ parcel, tracking }) => {
      const last = tracking.events.filter((event) => event.done).at(-1);
      return {
        trackingNo: parcel.trackingNo,
        courierName: tracking.courierName,
        delivered: tracking.delivered,
        lastEvent: last === undefined ? null : { title: last.title, at: last.at },
      };
    }),
    truncated: found.truncated,
  };
}

export function toSentMessagesDto(inquiryId: number, messages: InquiryDetail["messages"]): McpSentMessagesResult {
  return {
    inquiryId,
    messages: messages.map((message) => ({
      channel: message.channel,
      template: message.template,
      body: message.body,
      result: message.result,
      failureReason: message.failureReason,
      sentAt: message.createdAt.toISOString(),
    })),
  };
}

export function toRefundStatusDto(inquiryId: number, found: RefundStatus): McpRefundStatusResult {
  const { order, customer, payments } = found.detail;
  return {
    inquiryId,
    customerId: customer.id,
    order:
      order === null
        ? null
        : {
            orderNumber: order.orderNumber,
            status: ORDER_STATUS_LABELS[order.status],
            items: order.items.map(({ productName, quantity, lineTotal }) => ({ productName, quantity, lineTotal })),
            subtotal: order.subtotal,
            shippingFee: order.shippingFee,
            couponDiscount: order.couponDiscount,
            pointUsed: order.pointUsed,
            paidAmount: order.paidAmount,
            refundedTotal: order.refundedAmount,
          },
    cardPayments: payments.map((payment) => ({ paymentId: payment.id, status: payment.status, amount: payment.amount, cancelledAmount: payment.cancelledAmount })),
    points: { balance: found.pointBalance, orderEntries: found.pointEntries },
  };
}
