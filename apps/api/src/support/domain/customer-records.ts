// 문의 상세가 한 화면에 모아 보는 고객 기록: 고객 연락처, 주문과 결제 내역, 바깥 시스템(결제사 · 택배사 · 알림 채널) 기록.
// 고객 · 주문은 그랩마켓 DB에서 읽고, 바깥 기록은 partners 모듈의 조회로 읽는다. 상담원은 읽기만 한다.

export type OrderStatus = "paid" | "preparing" | "shipping" | "delivered" | "cancelled";

export interface CustomerProfile {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  joinedAt: Date;
  orderCount: number;
}

export interface CustomerOrder {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  createdAt: Date;
  items: { productName: string; quantity: number; lineTotal: number }[];
  subtotal: number;
  shippingFee: number;
  couponDiscount: number;
  pointUsed: number;
  paidAmount: number;
  refundedAmount: number;
}

export interface CustomerOrderRow {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  createdAt: Date;
  firstItemName: string;
  itemCount: number;
}

export interface CustomerRecords {
  findCustomer(customerId: number): CustomerProfile | undefined;
  /** 그 고객의 주문이면 주문, 아니면 undefined */
  findOrderOf(customerId: number, orderId: number): CustomerOrder | undefined;
  recentOrders(customerId: number, limit: number): CustomerOrderRow[];
}

// ---- partners 모듈의 조회(결제사 · 택배사 · 알림 채널). 조립 파일이 partners 서비스를 넘긴다 ----

export interface PaymentRecord {
  id: string;
  status: "approved" | "partially_cancelled" | "cancelled";
  amount: number;
  cancelledAmount: number;
  cardLabel: string;
  approvedAt: Date;
  webhookCount: number;
}

export interface ParcelRecord {
  parcel: { trackingNo: string };
  tracking: { courierName: string; delivered: boolean; events: { title: string; at: string; done: boolean }[] };
}

export interface MessageRecord {
  id: number;
  channel: "alimtalk" | "sms" | "ops";
  template: string;
  body: string;
  result: "sent" | "failed";
  failureReason: string | null;
  createdAt: Date;
}

export interface PaymentLookup {
  forOrder(orderNumber: string): PaymentRecord[];
}

export interface ParcelLookup {
  forOrder(orderNumber: string): ParcelRecord[];
}

export interface CustomerMessaging {
  sentTo(phone: string, limit: number): MessageRecord[];
  send(message: { channel: "alimtalk"; to: string; template: string; body: string; sender: string }): MessageRecord;
}

/** 답변이 달렸다고 고객에게 보내는 알림톡 */
export function answerAlimtalk(phone: string, inquiryTitle: string): { channel: "alimtalk"; to: string; template: string; body: string; sender: string } {
  return {
    channel: "alimtalk",
    to: phone,
    template: "문의 답변",
    body: `[그랩마켓] 문의에 답변이 달렸어요. 「${inquiryTitle}」 문의의 답변은 내 정보 > 1:1 문의에서 볼 수 있어요.`,
    sender: "support 모듈 · 문의 답변",
  };
}
