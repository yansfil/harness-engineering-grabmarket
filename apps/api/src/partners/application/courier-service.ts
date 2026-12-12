import type { Clock } from "@grabmarket/shared";
import { DomainError } from "../../shared/domain/domain-error.ts";
import { checkTrackingNo } from "../domain/couriers.ts";
import { type Parcel, type ParcelRepository, toTrackingSource, track, type Tracking } from "../domain/parcel.ts";

export interface ParcelView {
  parcel: Parcel;
  tracking: Tracking;
}

/** 가짜 택배사: 송장 등록과 조회. 등록은 늘 접수된다(형식이 맞으면). */
export class CourierService {
  readonly #parcels: ParcelRepository;
  readonly #clock: Clock;

  constructor(parcels: ParcelRepository, clock: Clock) {
    this.#parcels = parcels;
    this.#clock = clock;
  }

  /** 송장 등록. 같은 송장을 같은 주문으로 다시 등록하면 처음 등록을 돌려준다. */
  register(courierCode: string, trackingNo: string, orderNumber: string): Parcel {
    const problem = checkTrackingNo(courierCode, trackingNo);
    if (problem !== null) throw new RangeError(`택배사가 받지 않는 송장입니다: ${problem}`);
    const no = trackingNo.trim().toUpperCase();
    const existing = this.#parcels.find(no);
    if (existing !== undefined) {
      if (existing.orderNumber !== orderNumber) throw new DomainError("IDEMPOTENCY_KEY_REUSED", "다른 주문에 이미 등록된 송장 번호예요.");
      return existing;
    }
    const parcel: Parcel = { trackingNo: no, courierCode, orderNumber, registeredAt: this.#clock.now(), deliveredAt: null };
    this.#parcels.insert(parcel);
    return parcel;
  }

  /** 송장 번호로 추적. 택배사에 없는 송장이면 undefined. */
  trackParcel(trackingNo: string): ParcelView | undefined {
    const parcel = this.#parcels.find(trackingNo.trim().toUpperCase());
    if (parcel === undefined) return undefined;
    return { parcel, tracking: track(toTrackingSource(parcel), this.#clock.now()) };
  }

  /** 그 주문 번호로 등록된 송장과 지금 추적 상태. 상담원 문의 상세가 쓴다. */
  forOrder(orderNumber: string): ParcelView[] {
    const now = this.#clock.now();
    return this.#parcels.listForOrder(orderNumber).map((parcel) => ({ parcel, tracking: track(toTrackingSource(parcel), now) }));
  }

  search(text: string | null, limit: number): { parcels: ParcelView[]; total: number } {
    const now = this.#clock.now();
    return {
      parcels: this.#parcels.search({ text, limit }).map((parcel) => ({ parcel, tracking: track(toTrackingSource(parcel), now) })),
      total: this.#parcels.count(),
    };
  }
}
