import type { InquiryCategory } from "@grabmarket/contracts";
import type { Clock } from "@grabmarket/shared";
import type { SupportService } from "../support/application/support-service.ts";
import type { Inquiry } from "../support/domain/inquiry.ts";
import type { SessionUser } from "../shared/domain/session-user.ts";
import type { Prng } from "./prng.ts";
import { CATEGORY_WEIGHTS, fillScenario, matchesNeed, SCENARIOS } from "./support-seed.ts";

/** 문의에 걸 수 있는 주문. firstItem은 그 주문의 첫 상품 이름이다 */
export interface SimulatedOrder {
  id: number;
  customerId: number;
  status: string;
  firstItem: string;
}

const CATEGORIES = Object.keys(CATEGORY_WEIGHTS) as InquiryCategory[];

/** 새 1:1 문의를 한 건씩 흘려 보낸다. 시드와 같은 시나리오를 쓰고, HTTP 없이 같은 고객센터 서비스를 거치므로 문의함에 실제 문의와 똑같이 들어간다. */
export class InquirySimulator {
  readonly #support: SupportService;
  readonly #customers: SessionUser[];
  readonly #orders: SimulatedOrder[];
  readonly #productNames: string[];
  readonly #prng: Prng;
  readonly #clock: Clock;
  #sequence = 0;

  constructor(support: SupportService, customers: SessionUser[], orders: SimulatedOrder[], productNames: string[], prng: Prng, clock: Clock) {
    this.#support = support;
    this.#customers = customers;
    this.#orders = orders;
    this.#productNames = productNames;
    this.#prng = prng;
    this.#clock = clock;
  }

  /** 문의 하나를 남긴다. 고를 시나리오에 맞는 주문 · 고객 · 상품이 없으면(빈 DB) undefined. */
  askOne(): Inquiry | undefined {
    if (this.#customers.length === 0 || this.#productNames.length === 0) return undefined;
    const category = CATEGORIES[this.#prng.weightedIndex(CATEGORIES.map((item) => CATEGORY_WEIGHTS[item]))];
    const scenario = this.#prng.pick(SCENARIOS.filter((item) => item.category === category));
    const need = scenario.order;
    let order: SimulatedOrder | null = null;
    let customer: SessionUser;
    if (need === null) {
      customer = this.#prng.pick(this.#customers);
    } else {
      const candidates = this.#orders.filter((item) => matchesNeed(item.status, need));
      if (candidates.length === 0) return undefined;
      const picked = this.#prng.pick(candidates);
      const owner = this.#customers.find((item) => item.id === picked.customerId);
      if (owner === undefined) throw new Error(`주문 ${String(picked.id)}의 고객 ${String(picked.customerId)}을(를) 찾을 수 없습니다`);
      order = picked;
      customer = owner;
    }
    this.#sequence += 1;
    const { inquiry } = this.#support.ask(customer, {
      idempotencyKey: `sim-inquiry-${String(this.#clock.now().getTime())}-${String(this.#sequence)}`,
      category: scenario.category,
      orderId: order?.id ?? null,
      ...fillScenario(scenario, order?.firstItem ?? this.#prng.pick(this.#productNames)),
      photoIds: [],
    });
    return inquiry;
  }
}
