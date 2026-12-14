import {
  PARTNER_LIST_LIMIT,
  PartnerMessageListQuerySchema,
  PartnerParcelListQuerySchema,
  PartnerPaymentListQuerySchema,
  PartnerPaymentParamsSchema,
  ROUTES,
} from "@grabmarket/contracts";
import type { Router } from "express";
import type { Controller } from "../../shared/web/controller.ts";
import type { CourierService } from "../application/courier-service.ts";
import type { MessagingService } from "../application/messaging-service.ts";
import type { PaymentGatewayService } from "../application/payment-gateway-service.ts";
import { toMessageDto, toParcelDto, toPaymentDetailDto, toPaymentDto } from "./partners-mapper.ts";

export interface PartnersConsoleServices {
  payments: PaymentGatewayService;
  courier: CourierService;
  messaging: MessagingService;
}

/**
 * 개발 모드 바깥 시스템 콘솔 API(/_partners/api). 바깥 회사들의 테스트 대시보드 흉내라 로그인이 없다.
 * 조립 파일이 개발 모드에서만 등록하므로, 개발 모드가 아니면 모든 경로가 404다.
 */
export class PartnersConsoleController implements Controller {
  readonly #services: PartnersConsoleServices;

  constructor(services: PartnersConsoleServices) {
    this.#services = services;
  }

  register(router: Router): void {
    router.get(ROUTES.partnerPayments, (req, res) => {
      const query = PartnerPaymentListQuerySchema.parse(req.query);
      const { payments, counts } = this.#services.payments.search(query.q ?? null, query.from === undefined ? null : new Date(query.from), PARTNER_LIST_LIMIT + 1);
      res.json({
        payments: payments.slice(0, PARTNER_LIST_LIMIT).map((payment) => toPaymentDto(payment, payment.webhookCount)),
        counts,
        truncated: payments.length > PARTNER_LIST_LIMIT,
      });
    });

    router.get(ROUTES.partnerPayment, (req, res) => {
      const { paymentId } = PartnerPaymentParamsSchema.parse(req.params);
      res.json(toPaymentDetailDto(this.#services.payments.detail(paymentId)));
    });

    // 콘솔의 결제 취소: 남은 금액을 모두 취소한다. 다시 눌러도 한 번만 반영된다.
    router.post(ROUTES.partnerPaymentCancel, (req, res) => {
      const { paymentId } = PartnerPaymentParamsSchema.parse(req.params);
      this.#services.payments.cancelRemaining(paymentId, { idempotencyKey: `console-cancel-${paymentId}`, reason: "결제사 콘솔에서 취소" });
      res.json(toPaymentDetailDto(this.#services.payments.detail(paymentId)));
    });

    router.post(ROUTES.partnerPaymentWebhookResend, (req, res) => {
      const { paymentId } = PartnerPaymentParamsSchema.parse(req.params);
      const { event, responseStatus } = this.#services.payments.resendLatestWebhook(paymentId);
      res.json({ eventId: event.id, type: event.type, responseStatus, detail: toPaymentDetailDto(this.#services.payments.detail(paymentId)) });
    });

    router.get(ROUTES.partnerParcels, (req, res) => {
      const query = PartnerParcelListQuerySchema.parse(req.query);
      const { parcels, total } = this.#services.courier.search(query.q ?? null, PARTNER_LIST_LIMIT + 1);
      res.json({ parcels: parcels.slice(0, PARTNER_LIST_LIMIT).map(toParcelDto), total, truncated: parcels.length > PARTNER_LIST_LIMIT });
    });

    router.get(ROUTES.partnerMessages, (req, res) => {
      const query = PartnerMessageListQuerySchema.parse(req.query);
      const { messages, counts } = this.#services.messaging.search(query.channel, query.q ?? null, PARTNER_LIST_LIMIT + 1);
      res.json({ channel: query.channel, messages: messages.slice(0, PARTNER_LIST_LIMIT).map(toMessageDto), counts, truncated: messages.length > PARTNER_LIST_LIMIT });
    });
  }
}
