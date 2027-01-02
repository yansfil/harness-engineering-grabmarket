// 조립 파일: repository → service → controller를 여기서 한 번만 만들고 생성자로 넘긴다.
// 다른 파일은 의존성을 직접 new 하지 않는다.
import type { Database } from "@grabmarket/db";
import type { Clock } from "@grabmarket/shared";
import type { Express } from "express";
import { createApp } from "./app.ts";
import { AuthService } from "./auth/application/auth-service.ts";
import { CryptoSessionTokens } from "./auth/infra/crypto-session-tokens.ts";
import { ScryptPasswordHasher } from "./auth/infra/scrypt-password-hasher.ts";
import { SqliteSessionRepository } from "./auth/infra/sqlite-session-repository.ts";
import { SqliteUserRepository } from "./auth/infra/sqlite-user-repository.ts";
import { AuthController } from "./auth/web/auth-controller.ts";
import { createSessionMiddleware } from "./auth/web/session-middleware.ts";
import { CatalogService } from "./catalog/application/catalog-service.ts";
import { InCodeProductStoryRepository } from "./catalog/infra/in-code-product-story-repository.ts";
import { SqliteCatalogRepository } from "./catalog/infra/sqlite-catalog-repository.ts";
import { CatalogController } from "./catalog/web/catalog-controller.ts";
import { EventService } from "./events/application/event-service.ts";
import { InCodeEventRepository } from "./events/infra/in-code-event-repository.ts";
import { EventController } from "./events/web/event-controller.ts";
import { InventoryService } from "./inventory/application/inventory-service.ts";
import { SqliteInventoryRepository } from "./inventory/infra/sqlite-inventory-repository.ts";
import { InventoryController } from "./inventory/web/inventory-controller.ts";
import { CsDeskService } from "./mcp/application/cs-desk-service.ts";
import { McpController } from "./mcp/web/mcp-controller.ts";
import { AdminOrderService } from "./orders/application/admin-order-service.ts";
import { OrderService } from "./orders/application/order-service.ts";
import { SqliteOrderRepository } from "./orders/infra/sqlite-order-repository.ts";
import { AdminOrderController } from "./orders/web/admin-order-controller.ts";
import { MyOrderController } from "./orders/web/my-order-controller.ts";
import { OrderController } from "./orders/web/order-controller.ts";
import { ShippingPolicyController } from "./orders/web/shipping-policy-controller.ts";
import { ReviewService } from "./reviews/application/review-service.ts";
import { SqliteReviewRepository } from "./reviews/infra/sqlite-review-repository.ts";
import { ReviewController } from "./reviews/web/review-controller.ts";
import { SqliteUnitOfWork } from "./shared/infra/sqlite-unit-of-work.ts";
import { SupportService } from "./support/application/support-service.ts";
import { SqliteCustomerRecords } from "./support/infra/sqlite-customer-records.ts";
import { SqliteInquiryRepository } from "./support/infra/sqlite-inquiry-repository.ts";
import { SupportController } from "./support/web/support-controller.ts";
import { HealthController } from "./shared/web/health-controller.ts";
import { bootLegacy, LegacyRoutes } from "./legacy/legacyBootstrap.ts";
import { legacyCancelListener } from "./legacy/orderHooks.ts";
import { getBalance, orderHistory } from "./points/pointManager.ts";
import { ENV_REGISTRY } from "./config.ts";
import { CourierService } from "./partners/application/courier-service.ts";
import { MessagingService } from "./partners/application/messaging-service.ts";
import { PartnerPointService } from "./partners/application/partner-point-service.ts";
import { PaymentGatewayService } from "./partners/application/payment-gateway-service.ts";
import { PaymentWebhookReceiver } from "./partners/application/payment-webhook-receiver.ts";
import { PARTNER_POINT_LATENCY_MS } from "./partners/domain/partner-point.ts";
import type { PartnerIds } from "./partners/domain/payment.ts";
import { randomPartnerIds } from "./partners/infra/partner-ids.ts";
import { SqliteMessageRepository } from "./partners/infra/sqlite-message-repository.ts";
import { SqliteParcelRepository } from "./partners/infra/sqlite-parcel-repository.ts";
import { SqlitePartnerPointRepository } from "./partners/infra/sqlite-partner-point-repository.ts";
import { SqlitePaymentRepository } from "./partners/infra/sqlite-payment-repository.ts";
import { SqliteWebhookReceiptRepository } from "./partners/infra/sqlite-webhook-receipt-repository.ts";
import { timerWait } from "./partners/infra/timer-wait.ts";
import { PartnersConsoleController } from "./partners/web/partners-console-controller.ts";
import type { UnitOfWork } from "./shared/application/unit-of-work.ts";

export interface PartnersSettings {
  /** 바깥 시스템 콘솔(/_partners/api)과 상담원 MCP(/mcp)를 연다: 개발 모드에서만 */
  consoleEnabled: boolean;
  paymentSecretKey: string;
  /** 제휴 포인트사 잔액 확인에 걸리는 시간. 테스트는 0 */
  pointCheckDelayMs: number;
}

/** 운영 기본값: 콘솔 닫힘, 기본 테스트 키, 제휴 포인트 1.5초 */
export const DEFAULT_PARTNERS: PartnersSettings = {
  consoleEnabled: false,
  paymentSecretKey: ENV_REGISTRY.PAYMENT_SECRET_KEY.fallback,
  pointCheckDelayMs: PARTNER_POINT_LATENCY_MS,
};

export interface AppDependencies {
  db: Database;
  clock: Clock;
  /** 빼면 DEFAULT_PARTNERS */
  partners?: PartnersSettings;
}

/** 바깥 시스템(결제사 · 택배사 · 알림 채널 · 제휴 포인트)과 그랩마켓의 결제사 웹훅 받는 곳. 시드도 이것으로 조립한다. */
export function composePartners(db: Database, clock: Clock, uow: UnitOfWork, settings: PartnersSettings, ids: PartnerIds = randomPartnerIds) {
  const paymentWebhooks = new PaymentWebhookReceiver(new SqliteWebhookReceiptRepository(db), clock);
  return {
    paymentWebhooks,
    payments: new PaymentGatewayService(new SqlitePaymentRepository(db), paymentWebhooks, ids, uow, clock, settings.paymentSecretKey),
    courier: new CourierService(new SqliteParcelRepository(db), clock),
    messaging: new MessagingService(new SqliteMessageRepository(db), clock),
    partnerPoints: new PartnerPointService(new SqlitePartnerPointRepository(db), timerWait, settings.pointCheckDelayMs, clock),
  };
}

/** 서비스까지 조립한다. 시드와 주문 시뮬레이터는 HTTP 없이 같은 서비스를 쓴다. */
export function composeServices({ db, clock, partners = DEFAULT_PARTNERS }: AppDependencies) {
  const uow = new SqliteUnitOfWork(db);
  const auth = new AuthService(
    new SqliteUserRepository(db),
    new SqliteSessionRepository(db),
    new ScryptPasswordHasher(),
    new CryptoSessionTokens(),
    clock,
  );
  const catalog = new CatalogService(new SqliteCatalogRepository(db), new InCodeProductStoryRepository());
  const events = new EventService(new InCodeEventRepository(), catalog);
  const inventory = new InventoryService(new SqliteInventoryRepository(db), uow, clock);
  const orderRepository = new SqliteOrderRepository(db);
  const orders = new OrderService(orderRepository, catalog, inventory, uow, clock, [legacyCancelListener]);
  const adminOrders = new AdminOrderService(orderRepository, uow, clock);
  const reviews = new ReviewService(new SqliteReviewRepository(db), uow, clock);
  const partnerServices = composePartners(db, clock, uow, partners);
  const support = new SupportService(new SqliteInquiryRepository(db), new SqliteCustomerRecords(db), partnerServices, uow, clock);
  return { uow, clock, auth, catalog, events, inventory, orders, adminOrders, orderRepository, reviews, support, ...partnerServices };
}

export function composeApp(dependencies: AppDependencies): Express {
  const services = composeServices(dependencies);
  const { auth, catalog, events, inventory, orders, adminOrders, orderRepository, reviews, support } = services;
  bootLegacy(dependencies.db, services);
  const devControllers = (dependencies.partners ?? DEFAULT_PARTNERS).consoleEnabled 
    ? [new PartnersConsoleController(services), new McpController(new CsDeskService(support, services.courier, { balance: getBalance, forOrder: orderHistory }))]
    : [];
  return createApp(createSessionMiddleware(auth), [
    ...devControllers,
    new HealthController(),
    new AuthController(auth),
    new CatalogController(catalog),
    new EventController(events),
    new ShippingPolicyController(),
    new OrderController(orders),
    new MyOrderController(orderRepository),
    new AdminOrderController(adminOrders),
    new InventoryController(inventory),
    new ReviewController(reviews),
    new SupportController(support, reviews),
    new LegacyRoutes(),
  ]);
}
