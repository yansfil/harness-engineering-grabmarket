// 고객센터 시드: 상담원 계정 하나, 답변 템플릿 8개, 1:1 문의 약 300건.
// 문의 · 배정 · 답변은 실제 고객센터 서비스를 같은 규칙으로 거쳐 만든다. 답변하면 고객 번호로 알림톡이 나가 발신함에 남는다(끝자리 0은 실패).
// 일부 문의는 이슈 백로그의 고객센터발 요청(부분 환불, 환불 예정일, 재입고 알림, 검색 등)이 나온 글이다.
import { DEMO_ACCOUNTS, fillTemplate, type InquiryCategory } from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import { hashPassword } from "../auth/infra/scrypt-password-hasher.ts";
import type { composeServices } from "../composition.ts";
import type { SessionUser } from "../shared/domain/session-user.ts";
import { selectAll } from "../shared/infra/rows.ts";
import { Prng } from "./prng.ts";
import type { SeedClock } from "./seed-clock.ts";

type Services = ReturnType<typeof composeServices>;

const PRNG_SEED = 20_261_124;
export const SEED_INQUIRY_COUNT = 300;
/** 문의는 기준일 전 이만큼의 날 동안 들어왔다. */
const INQUIRY_DAYS = 45;
/** 기준일 전 이 시간 안에 들어온 문의는 아직 답이 없다(새 문의나 답변 중). */
const OPEN_HOURS = 30;
const HOUR_MS = 3_600_000;
/** 가장 늦은 문의도 기준일보다 이만큼 앞이라, 맡거나 답한 시각이 기준일을 넘지 않는다. */
const LATEST_GAP_MS = 30 * 60_000;
const DAY_MS = 24 * HOUR_MS;

export type OrderNeed = "shipping" | "delivered" | "any" | null;

export interface Scenario {
  category: InquiryCategory;
  /** 걸 주문의 상태. null이면 주문과 관계없는 문의 */
  order: OrderNeed;
  title: string;
  /** {상품명}은 걸린 주문의 첫 상품(주문이 없으면 아무 상품)으로 채운다 */
  body: string;
  /** 본문이 「두 개를 시켰는데」처럼 수량을 말하면 그 수량으로 산 줄이 있는 주문에만 걸고, {상품명}은 그 줄로 채운다 */
  quantity?: number;
  /** 답변 템플릿 제목. 없으면 answer로 답한다 */
  template?: string;
  answer?: string;
}

const TEMPLATES: { category: InquiryCategory; title: string; body: string }[] = [
  {
    category: "delivery",
    title: "배송 지연 안내",
    body: "{고객명} 고객님, 기다리게 해 드려 죄송해요. 주문 {주문번호}은 택배사 물량이 몰려 하루 정도 늦어지고 있어요.\n{택배사} 송장 {송장번호}로 배송 상황을 보실 수 있어요.",
  },
  {
    category: "delivery",
    title: "송장 조회 방법",
    body: "{고객명} 고객님, 주문 {주문번호}의 송장은 {택배사} {송장번호}예요.\n내 주문 > 배송 조회에서 단계별로 보실 수 있고, 택배사 사이트에서는 등록되고 반나절쯤 뒤부터 조회돼요.",
  },
  {
    category: "delivery",
    title: "받는 곳 바꾸기",
    body: "{고객명} 고객님, 주문 {주문번호}의 받는 곳 메모를 말씀하신 대로 바꿔 두었어요.\n이미 배송이 시작됐다면 택배 기사님께도 같은 내용을 전해 드렸어요.",
  },
  {
    category: "return_refund",
    title: "반품 접수 안내",
    body: "{고객명} 고객님, 불편을 드려 죄송해요. 말씀해 주신 내용으로 상한 상품을 확인했어요.\n주문 상세 → 반품 · 교환에서 '{상품명}'을 골라 반품을 신청해 주시면, 택배 기사님이 회수한 뒤 영업일 2일 안에 결제하신 수단으로 환불해 드려요.\n회수 비용은 저희가 부담해요.",
  },
  {
    category: "return_refund",
    title: "환불 처리 기간",
    body: "{고객명} 고객님, 주문 {주문번호}의 환불은 포인트로 내신 몫은 바로 돌아가고, 카드로 내신 몫은 취소일부터 영업일 3일 안에 카드사를 거쳐 돌아가요.",
  },
  {
    category: "order_payment",
    title: "쿠폰은 결제 전에만",
    body: "{고객명} 고객님, 쿠폰은 주문서에서 결제하기 전에만 적용할 수 있어요. 이미 결제한 주문 {주문번호}에는 쿠폰을 더할 수 없어 죄송해요.\n쿠폰은 기한 안이라면 다음 주문에 그대로 쓰실 수 있어요.",
  },
  {
    category: "order_payment",
    title: "결제 내역 보기",
    body: "{고객명} 고객님, 주문 {주문번호}의 결제 금액은 내 주문 상세의 결제 내역에서 상품 · 배송비 · 쿠폰 · 포인트로 나눠 보실 수 있어요.",
  },
  {
    category: "product",
    title: "유통기한 안내",
    body: "{고객명} 고객님, 문의하신 {상품명}은 포장에 적힌 날짜를 기준으로 드셔 주세요. 받으신 뒤에는 냉장 보관을 권해요.",
  },
];

/** 고객 문의 시나리오. 시드와 문의 시뮬레이터(npm run inquiries:simulate)가 같이 쓴다. */
export const SCENARIOS: Scenario[] = [
  // 배송
  { category: "delivery", order: "shipping", title: "송장 번호가 택배사 사이트에서 조회가 안 돼요", body: "송장 번호를 택배사 사이트에 넣었는데 조회가 안 된다고 나와요. 언제부터 볼 수 있나요?", template: "송장 조회 방법" },
  { category: "delivery", order: "shipping", title: "배송이 언제 오나요?", body: "{상품명} 주문했는데 아직 배송 중으로만 나와요. 오늘 받을 수 있을까요?", template: "배송 지연 안내" },
  { category: "delivery", order: "shipping", title: "받는 주소를 회사로 바꾸고 싶어요", body: "낮에는 집에 사람이 없어서요. {상품명} 받는 곳을 회사로 바꿀 수 있을까요?", template: "받는 곳 바꾸기" },
  {
    category: "delivery",
    order: "delivered",
    title: "두 상자를 시켰는데 한 상자만 먼저 왔어요",
    body: "{상품명} 두 개를 시켰는데 하나만 왔어요. 나머지는 따로 오나요?",
    quantity: 2,
    answer: "고객님, 확인해 보니 같은 송장으로 두 상자가 함께 나갔고 택배사에서 나눠 실어 하루 차이로 도착했어요. 오늘 안에 나머지 한 상자를 받으실 거예요.",
  },
  {
    category: "delivery",
    order: "delivered",
    title: "배송 알림톡을 못 받았어요",
    body: "배송이 끝났다는 알림톡이 안 왔어요. 문자로라도 받을 수는 없나요?",
    answer: "고객님, 카카오톡을 쓰지 않는 번호에는 알림톡이 가지 않아요. 지금은 문자로 대신 보내 드리지 못해서, 배송 상황은 내 주문 > 배송 조회에서 확인 부탁드려요.",
  },
  // 반품 · 환불
  { category: "return_refund", order: "delivered", title: "세 개 시켰는데 하나만 깨져서 왔어요", body: "{상품명} 세 개 중에 하나만 깨져서 왔어요. 그것만 환불해 주실 수 있나요? 전체를 취소하고 다시 주문하기는 번거로워요.", template: "반품 접수 안내", quantity: 3 },
  { category: "return_refund", order: "delivered", title: "상한 상품이 섞여 있었어요", body: "{상품명} 상자를 열어 보니 몇 개가 물러 있었어요. 어떻게 하면 되나요?", template: "반품 접수 안내" },
  {
    category: "return_refund",
    order: "delivered",
    title: "반품 신청했는데 회수 기사님이 아직 안 오셨어요",
    body: "반품 신청한 지 이틀이 지났는데 회수하러 오지 않으셨어요. 언제 오시나요?",
    answer: "고객님, 회수 접수가 택배사에 넘어간 것을 확인했어요. 내일 중으로 기사님이 방문하실 예정이고, 회수되면 환불은 영업일 2일 안에 진행돼요.",
  },
  {
    category: "return_refund",
    order: null,
    title: "주문을 취소했는데 환불은 언제 들어오나요?",
    body: "어제 주문을 취소했는데 주문 상세에는 환불 금액만 나오고 언제 들어오는지가 없어요.",
    answer: "고객님, 포인트로 내신 몫은 취소와 함께 바로 돌아가고, 카드로 내신 몫은 취소일부터 영업일 3일 안에 카드사를 거쳐 돌아가요.",
  },
  // 주문 · 결제
  { category: "order_payment", order: "any", title: "쿠폰을 깜빡하고 안 썼는데 지금 적용할 수 있나요?", body: "결제하고 나서 보니 쿠폰을 안 썼더라고요. 지금이라도 적용할 수 있을까요?", template: "쿠폰은 결제 전에만" },
  { category: "order_payment", order: "any", title: "결제 금액이 생각보다 많이 나왔어요", body: "{상품명} 주문했는데 결제 금액이 장바구니에서 본 것보다 많아요. 왜 그런가요?", template: "결제 내역 보기" },
  {
    category: "order_payment",
    order: null,
    title: "취소했는데 적립 포인트가 그대로 있어요",
    body: "주문을 취소했는데 그 주문으로 쌓인 포인트가 그대로 남아 있어요. 써도 되는 건가요?",
    answer: "고객님, 알려 주셔서 감사해요. 취소한 주문의 적립 포인트를 어떻게 할지는 지금 정하고 있어요. 정해지면 다시 안내해 드릴게요.",
  },
  // 상품
  { category: "product", order: null, title: "유통기한이 받은 날부터 며칠인가요?", body: "{상품명} 사려고 하는데 받은 날부터 며칠 정도 두고 먹을 수 있나요?", template: "유통기한 안내" },
  {
    category: "product",
    order: null,
    title: "품절이라 못 샀는데 다시 들어오면 알려 줄 수 있나요?",
    body: "{상품명}이 품절이라 못 샀어요. 다시 들어오면 알려 주실 수 있나요?",
    answer: "고객님, 아직 재입고 알림 기능이 없어 따로 알려 드리지 못해요. 상품 상세에서 재고가 다시 들어왔는지 확인 부탁드려요.",
  },
  {
    category: "product",
    order: null,
    title: "무항생제 계란은 어느 농장에서 오나요?",
    body: "아이 먹일 계란을 찾고 있어요. 어느 농장에서 오는지 알 수 있을까요?",
    answer: "고객님, 상품 상세의 상품 정보 탭에 산지와 농장 인증 정보를 적어 두었어요. 더 궁금한 점이 있으면 언제든 남겨 주세요.",
  },
  // 기타
  {
    category: "other",
    order: null,
    title: "이어폰을 쳤는데 아무것도 안 나와요",
    body: "검색창에 이어폰이라고 쳤는데 결과가 하나도 없어요. 파는 게 없는 건가요?",
    answer: "고객님, 말씀해 주신 검색 결과를 개발에 전달했어요. 지금은 상품 이름에 든 글자로만 찾아서 다른 이름으로 등록된 상품이 빠질 수 있어요.",
  },
  {
    category: "other",
    order: null,
    title: "검색했더니 품절만 맨 위에 나와요",
    body: "검색하면 품절 상품이 맨 위에 나와서 한참 내려야 해요.",
    answer: "고객님, 검색 결과에서 「품절 상품 빼기」를 켜시면 살 수 있는 상품만 보여요. 말씀해 주신 순서 문제는 개발에 전달했어요.",
  },
  {
    category: "other",
    order: null,
    title: "화면 읽기 프로그램으로 주문이 안 돼요",
    body: "화면 읽기 프로그램으로 장바구니에서 수량을 바꾸는데 「버튼」이라고만 읽혀요. 합계가 바뀌어도 알려 주지 않아요.",
    answer: "고객님, 불편을 드려 정말 죄송해요. 말씀해 주신 내용을 개발에 그대로 전달했어요. 고쳐지면 다시 알려 드릴게요.",
  },
  {
    category: "other",
    order: null,
    title: "포인트 소멸 예정일은 어디서 보나요?",
    body: "포인트가 곧 없어진다는 말을 들었는데 어디서 확인하나요?",
    answer: "고객님, 내 정보 > 포인트에서 적립 · 사용 · 소멸 내역을 보실 수 있어요.",
  },
  {
    category: "other",
    order: null,
    title: "리뷰에 욕설이 달려 있어요",
    body: "제가 산 상품 리뷰에 욕설이 있어서 신고했는데 아직 보여요.",
    answer: "고객님, 신고해 주신 리뷰를 확인하고 가렸어요. 알려 주셔서 감사해요.",
  },
];

export const CATEGORY_WEIGHTS: Record<InquiryCategory, number> = { delivery: 32, return_refund: 25, order_payment: 18, product: 13, other: 12 };

interface OrderRow {
  id: number;
  order_number: string;
  customer_id: number;
  status: string;
  created_at: string;
  first_item: string;
}

/** 시나리오에 걸 주문의 상태인지 본다. 배송 중은 준비 중까지, any는 취소만 뺀다. */
export function matchesNeed(status: string, need: Exclude<OrderNeed, null>): boolean {
  if (need === "any") return status !== "cancelled";
  if (need === "shipping") return status === "shipping" || status === "preparing";
  return status === "delivered";
}

/** 시나리오의 {상품명}을 채운 문의 제목과 본문 */
export function fillScenario(scenario: Scenario, productName: string): { title: string; body: string } {
  return { title: scenario.title.replaceAll("{상품명}", productName), body: scenario.body.replaceAll("{상품명}", productName) };
}

function scenarioTitled(prefix: string): Scenario {
  const scenario = SCENARIOS.find((item) => item.title.startsWith(prefix));
  if (scenario === undefined) throw new Error(`문의 시나리오가 없습니다: ${prefix}`);
  return scenario;
}

/** 로그인 고객이 문의함과 내 문의에서 바로 볼 수 있게 정해 둔 문의 */
const DEMO_INQUIRIES: { customer: 0 | 1; scenario: Scenario; hoursAgo: number; state: "new" | "working" | "answered" }[] = [
  {
    customer: 0,
    hoursAgo: 1.5,
    state: "new",
    scenario: { category: "return_refund", order: "delivered", title: "상자가 눌려서 왔어요. 일부만 환불되나요?", body: "{상품명} 상자 모서리가 눌려서 몇 개가 상해 있었어요. 나머지는 괜찮아서 전부 반품하기보다는 상한 만큼만 환불받고 싶어요." },
  },
  {
    customer: 0,
    hoursAgo: 60,
    state: "answered",
    scenario: { category: "delivery", order: "delivered", title: "새벽 배송 받는 곳을 공동현관 앞으로 바꿀 수 있나요?", body: "내일 새벽에 받는 주문인데 1층 공동현관 비밀번호가 바뀌어서요. 공동현관 앞에 두고 가 주시면 좋겠어요.", template: "받는 곳 바꾸기" },
  },
  {
    customer: 0,
    hoursAgo: 290,
    state: "answered",
    scenario: scenarioTitled("무항생제 계란은"),
  },
  { customer: 1, hoursAgo: 8, state: "working", scenario: scenarioTitled("주문을 취소했는데") },
];

interface PlannedInquiry {
  at: Date;
  customer: SessionUser;
  scenario: Scenario;
  order: OrderRow | null;
  productName: string;
  state: "new" | "working" | "answered";
}

/** 주문 · 결제사 · 알림 시드가 끝난 뒤에 부른다. 상담원 계정을 만들고 문의를 채운다. */
export function seedSupport(db: Database, services: Services, clock: SeedClock, baseDate: Date): void {
  const prng = new Prng(PRNG_SEED);
  const agent = insertAgent(db, prng, baseDate);
  const admin = selectAll<SessionUser>(db, "SELECT id, email, name, role, phone, address FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")[0];
  if (admin === undefined) throw new Error("관리자 계정이 없습니다");
  const templateIds = insertTemplates(db, baseDate);

  const customers = new Map(selectAll<SessionUser>(db, "SELECT id, email, name, role, phone, address FROM users WHERE role = 'customer' ORDER BY id").map((user) => [user.id, user]));
  const productNames = selectAll<{ name: string }>(db, "SELECT name FROM products ORDER BY id").map((row) => row.name);
  const since = new Date(baseDate.getTime() - INQUIRY_DAYS * DAY_MS);
  const orders = selectAll<OrderRow>(
    db,
    `SELECT o.id, o.order_number, o.customer_id, o.status, o.created_at,
            (SELECT i.product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.id LIMIT 1) AS first_item
       FROM orders o WHERE o.created_at >= ? ORDER BY o.id`,
    since.toISOString(),
  );
  const ordersFor = (need: OrderNeed): OrderRow[] => (need === null ? [] : orders.filter((order) => matchesNeed(order.status, need)));
  const itemsOf = new Map<number, { product_name: string; quantity: number }[]>();
  for (const item of selectAll<{ order_id: number; product_name: string; quantity: number }>(
    db,
    "SELECT i.order_id, i.product_name, i.quantity FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.created_at >= ? ORDER BY i.id",
    since.toISOString(),
  )) {
    const list = itemsOf.get(item.order_id) ?? [];
    list.push(item);
    itemsOf.set(item.order_id, list);
  }
  /** 시나리오가 수량을 말하면 그 수량으로 산 첫 줄의 상품, 아니면 첫 상품 */
  const productFor = (scenario: Scenario, order: OrderRow): string | undefined =>
    scenario.quantity === undefined ? order.first_item : itemsOf.get(order.id)?.find((item) => item.quantity === scenario.quantity)?.product_name;
  const customerOf = (id: number): SessionUser => {
    const customer = customers.get(id);
    if (customer === undefined) throw new Error(`고객 ${String(id)}을(를) 찾을 수 없습니다`);
    return customer;
  };

  const demoEmails = DEMO_ACCOUNTS.filter((account) => account.role === "customer").map((account) => account.email);
  const demoCustomers = demoEmails.map((email) => [...customers.values()].find((customer) => customer.email === email));
  const planned: PlannedInquiry[] = DEMO_INQUIRIES.map((demo) => {
    const customer = demoCustomers[demo.customer];
    if (customer === undefined) throw new Error("로그인 고객이 없습니다");
    const at = new Date(baseDate.getTime() - demo.hoursAgo * HOUR_MS);
    const order = demo.scenario.order === null ? null : (ordersFor(demo.scenario.order).filter((row) => row.customer_id === customer.id && new Date(row.created_at) < at).at(-1) ?? null);
    if (demo.scenario.order !== null && order === null) throw new Error(`${customer.email}에게 문의에 걸 주문이 없습니다`);
    return { at, customer, scenario: demo.scenario, order, productName: order?.first_item ?? prng.pick(productNames), state: demo.state };
  });

  const categories = Object.keys(CATEGORY_WEIGHTS) as InquiryCategory[];
  const weights = categories.map((category) => CATEGORY_WEIGHTS[category]);
  const allCustomers = [...customers.values()];
  while (planned.length < SEED_INQUIRY_COUNT) {
    const category = categories[prng.weightedIndex(weights)];
    const scenario = prng.pick(SCENARIOS.filter((item) => item.category === category));
    const candidates = ordersFor(scenario.order).filter((order) => productFor(scenario, order) !== undefined);
    let order: OrderRow | null = null;
    let at: Date;
    let customer: SessionUser;
    if (scenario.order === null) {
      at = new Date(since.getTime() + Math.floor(prng.next() * (INQUIRY_DAYS * DAY_MS - LATEST_GAP_MS)));
      customer = prng.pick(allCustomers);
    } else {
      order = prng.pick(candidates);
      const placed = new Date(order.created_at).getTime();
      // 배송 완료 주문은 받은 뒤 며칠 안에, 배송 중 · 다른 주문은 주문하고 하루 이틀 안에 묻는다.
      const lag = (scenario.order === "delivered" ? prng.int(48, 140) : prng.int(2, 40)) * HOUR_MS;
      at = new Date(Math.min(placed + lag, baseDate.getTime() - LATEST_GAP_MS - prng.int(0, 600) * 60_000));
      if (at.getTime() <= placed) continue;
      customer = customerOf(order.customer_id);
    }
    const open = baseDate.getTime() - at.getTime() < OPEN_HOURS * HOUR_MS;
    const state = open ? (prng.next() < 0.3 ? "working" : "new") : "answered";
    planned.push({ at, customer, scenario, order, productName: (order === null ? undefined : productFor(scenario, order)) ?? prng.pick(productNames), state });
  }

  planned.sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const [index, plan] of planned.entries()) {
    clock.set(plan.at);
    const { inquiry } = services.support.ask(plan.customer, {
      idempotencyKey: `seed-inquiry-${String(index + 1)}`,
      category: plan.scenario.category,
      orderId: plan.order?.id ?? null,
      ...fillScenario(plan.scenario, plan.productName),
      photoIds: [],
    });
    if (plan.state === "new") continue;
    const staff = plan.state === "working" || prng.next() < 0.85 ? agent : admin;
    const handledAt = Math.max(plan.at.getTime() + 60_000, Math.min(plan.at.getTime() + prng.int(20, plan.state === "working" ? 240 : 1_200) * 60_000, baseDate.getTime() - 60_000));
    clock.set(new Date(handledAt));
    if (plan.state === "working") {
      services.support.assign(staff, inquiry.id);
      continue;
    }
    const detail = services.support.detail(inquiry.id);
    const template = plan.scenario.template === undefined ? undefined : templateIds.get(plan.scenario.template);
    const parcel = detail.parcels[0];
    const body =
      template !== undefined
        ? fillTemplate(template.body, {
            고객명: plan.customer.name,
            주문번호: detail.order?.orderNumber,
            상품명: plan.productName,
            송장번호: parcel?.parcel.trackingNo,
            택배사: parcel?.tracking.courierName,
          })
        : `${plan.customer.name} ${plan.scenario.answer ?? "고객님, 문의 주셔서 감사해요. 확인해서 처리해 드렸어요."}`;
    services.support.answer(staff, inquiry.id, { body, templateId: template?.id ?? null });
  }
}

function insertAgent(db: Database, prng: Prng, baseDate: Date): SessionUser {
  const account = DEMO_ACCOUNTS.find((item) => item.role === "agent");
  if (account === undefined) throw new Error("상담원 교육용 계정이 없습니다");
  // 데모 계정은 salt를 고정해야 시드를 다시 돌려도 해시가 같다. 실서비스 방식이 아니라 교육용이다.
  const salt = Buffer.from(Array.from({ length: 16 }, () => prng.int(0, 255)));
  const createdAt = new Date(baseDate.getTime() - 120 * DAY_MS).toISOString();
  const result = db
    .prepare("INSERT INTO users (email, name, role, password_hash, phone, address, created_at) VALUES (?, ?, 'agent', ?, NULL, NULL, ?)")
    .run(account.email, account.name, hashPassword(account.password, salt), createdAt);
  return { id: Number(result.lastInsertRowid), email: account.email, name: account.name, role: "agent", phone: null, address: null };
}

function insertTemplates(db: Database, baseDate: Date): Map<string, { id: number; body: string }> {
  const insert = db.prepare("INSERT INTO support_reply_templates (category, title, body, sort_order, updated_at) VALUES (?, ?, ?, ?, ?)");
  const ids = new Map<string, { id: number; body: string }>();
  for (const [index, template] of TEMPLATES.entries()) {
    const updatedAt = new Date(baseDate.getTime() - (80 - index * 7) * DAY_MS).toISOString();
    const result = insert.run(template.category, template.title, template.body, index + 1, updatedAt);
    ids.set(template.title, { id: Number(result.lastInsertRowid), body: template.body });
  }
  return ids;
}
