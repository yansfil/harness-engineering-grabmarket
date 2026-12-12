// 가짜 택배사: 송장 등록과 추적. 단계는 등록 시각을 기준으로 흉내 낸다(배송 영역의 단계표를 쓴다).
import { isDeliveredBy, timeline } from "../../delivery/domain/trackingSteps.ts";
import { findCourier } from "./couriers.ts";

export interface Parcel {
  trackingNo: string;
  courierCode: string;
  orderNumber: string;
  registeredAt: Date;
  /** 택배사가 따로 정한 배송 완료 시각. 없으면 기본 일정대로 흐른다. */
  deliveredAt: Date | null;
}

export interface TrackingEvent {
  key: string;
  title: string;
  location: string;
  at: string;
  atText: string;
  done: boolean;
}

export interface Tracking {
  courier: string;
  courierName: string;
  trackingNo: string;
  events: TrackingEvent[];
  delivered: boolean;
}

/** 추적에 필요한 송장 정보. 배송 영역의 송장 행(shipments)도 이 모양이다. */
export interface TrackingSource {
  courier_code: string;
  tracking_no: string;
  registered_at: string;
  delivered_at: string | null;
}

export interface ParcelSearch {
  /** 송장 번호나 주문 번호의 일부 */
  text: string | null;
  limit: number;
}

export interface ParcelRepository {
  find(trackingNo: string): Parcel | undefined;
  insert(parcel: Parcel): void;
  search(search: ParcelSearch): Parcel[];
  /** 그 주문 번호로 등록된 송장(등록 최신순) */
  listForOrder(orderNumber: string): Parcel[];
  count(): number;
}

export function courierNameOf(code: string): string {
  return findCourier(code)?.name ?? code;
}

/** 택배사 조회: 단계별 시각과 배송 완료 여부 */
export function track(source: TrackingSource, now: Date | string): Tracking {
  const events = timeline(source.registered_at, source.delivered_at, now) as TrackingEvent[];
  return {
    courier: source.courier_code,
    courierName: courierNameOf(source.courier_code),
    trackingNo: source.tracking_no.trim(),
    events,
    delivered: source.delivered_at !== null ? true : isDeliveredBy(source.registered_at, now),
  };
}

export function toTrackingSource(parcel: Parcel): TrackingSource {
  return {
    courier_code: parcel.courierCode,
    tracking_no: parcel.trackingNo,
    registered_at: parcel.registeredAt.toISOString(),
    delivered_at: parcel.deliveredAt === null ? null : parcel.deliveredAt.toISOString(),
  };
}
