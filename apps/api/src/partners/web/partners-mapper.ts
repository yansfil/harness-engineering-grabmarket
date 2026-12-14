import type {
  PartnerMessageListResponse,
  PartnerParcel,
  PartnerPayment as PartnerPaymentDto,
  PartnerPaymentDetailResponse,
} from "@grabmarket/contracts";
import type { ParcelView } from "../application/courier-service.ts";
import type { PaymentDetail } from "../application/payment-gateway-service.ts";
import type { SentMessage } from "../domain/message.ts";
import type { PartnerPayment } from "../domain/payment.ts";

export function toPaymentDto(payment: PartnerPayment, webhookCount: number): PartnerPaymentDto {
  return {
    id: payment.id,
    orderNumber: payment.orderNumber,
    amount: payment.amount,
    cancelledAmount: payment.cancelledAmount,
    status: payment.status,
    cardLabel: payment.cardLabel,
    approvedAt: payment.approvedAt.toISOString(),
    webhookCount,
  };
}

export function toPaymentDetailDto(detail: PaymentDetail): PartnerPaymentDetailResponse {
  return {
    payment: toPaymentDto(detail.payment, detail.webhookCount),
    idempotencyKey: detail.payment.idempotencyKey,
    cancels: detail.cancels.map((cancel) => ({ amount: cancel.amount, reason: cancel.reason, createdAt: cancel.createdAt.toISOString() })),
    logs: detail.logs.map((log) => ({ message: log.message, at: log.at.toISOString() })),
  };
}

export function toParcelDto({ parcel, tracking }: ParcelView): PartnerParcel {
  const current = tracking.events.filter((event) => event.done).at(-1);
  return {
    trackingNo: parcel.trackingNo,
    courierCode: parcel.courierCode,
    courierName: tracking.courierName,
    orderNumber: parcel.orderNumber,
    registeredAt: parcel.registeredAt.toISOString(),
    currentStep: current?.title ?? "접수 대기",
    delivered: tracking.delivered,
    events: tracking.events.map((event) => ({ title: event.title, location: event.location, at: event.at, done: event.done })),
  };
}

export function toMessageDto(message: SentMessage): PartnerMessageListResponse["messages"][number] {
  return {
    id: message.id,
    channel: message.channel,
    to: message.to,
    template: message.template,
    body: message.body,
    result: message.result,
    failureReason: message.failureReason,
    sender: message.sender,
    createdAt: message.createdAt.toISOString(),
  };
}

