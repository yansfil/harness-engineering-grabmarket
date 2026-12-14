// 리뷰 시드: 배송 완료한 주문 줄에만, 실제 리뷰 서비스를 거쳐 약 3,000건을 만든다.
// 고정 난수만 쓰므로 같은 기준일이면 언제 돌려도 같은 데이터가 나온다. 일부는 사진이 있고, 일부는 신고되거나 숨겨져 있다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { DEMO_ACCOUNTS, REVIEW_WINDOW_DAYS } from "@grabmarket/contracts";
import type { Database } from "@grabmarket/db";
import { REPO_ROOT } from "../config.ts";
import type { composeServices } from "../composition.ts";
import type { SessionUser } from "../shared/domain/session-user.ts";
import { Prng } from "./prng.ts";
import type { SeedClock } from "./seed-clock.ts";

export const SEED_REVIEW_COUNT = 3_000;
const PRNG_SEED = 20_261_123;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** 로그인 고객은 최근 며칠 안에 배송된 줄을 일부러 쓰지 않은 채 남겨 둔다("쓸 수 있는 리뷰"가 보이게). */
const DEMO_UNWRITTEN_DAYS = 10;
const PHOTO_REVIEW_RATE = 0.05;
const REPORTED_RATE = 0.03;
const HIDDEN_AMONG_REPORTED = 0.4;

type Services = ReturnType<typeof composeServices>;

interface Candidate {
  orderItemId: number;
  customerId: number;
  baseKey: string;
  imagePath: string;
  category: string;
  quantity: number;
  deliveredAt: Date;
}

interface CandidateRow {
  order_item_id: number;
  customer_id: number;
  base_key: string;
  image_path: string;
  category: string;
  quantity: number;
  delivered_at: string;
}

const RATING_WEIGHTS = [4, 6, 10, 25, 55]; // 1점 ~ 5점

type Tier = "good" | "mixed" | "bad";

const OPENERS: Record<Tier, string[]> = {
  good: ["받아 보고 만족했어요.", "이번에 처음 시켜 봤는데 좋아요.", "기대한 만큼 괜찮아요.", "다시 주문했어요."],
  mixed: ["무난하게 쓰고 있어요.", "받아 봤는데 평범해요.", "나쁘지는 않은데 아쉬운 점도 있어요."],
  bad: ["기대와 달라서 아쉬워요.", "받아 보고 조금 실망했어요.", "사진과 차이가 있어요."],
};

const BY_CATEGORY: Record<string, Record<Tier, string[]>> = {
  food: {
    good: ["맛이 좋고 신선해서 만족했어요.", "포장이 꼼꼼해서 상한 것 없이 도착했어요.", "가족들이 다 좋아해서 재구매할 예정이에요.", "양이 넉넉하고 품질이 좋아요.", "유통기한이 넉넉해서 안심하고 먹고 있어요."],
    mixed: ["맛은 무난해요. 가격을 생각하면 나쁘지 않아요.", "기대했던 것보다는 평범한 맛이에요.", "양은 괜찮은데 포장이 조금 아쉬웠어요."],
    bad: ["생각보다 맛이 별로예요. 다시 사지는 않을 것 같아요.", "포장이 부실해서 일부가 상해서 왔어요.", "양이 사진보다 적어서 실망했어요."],
  },
  living: {
    good: ["튼튼하고 마감이 깔끔해요.", "집에 두니 공간이 정리되고 쓰기 편해요.", "써 보니 가격 대비 품질이 좋아요.", "냄새도 없고 디자인이 단정해요."],
    mixed: ["쓸 만은 한데 마감이 조금 거칠어요.", "기능은 괜찮아요. 색은 사진과 약간 달라요."],
    bad: ["조립이 어렵고 설명서가 불친절해요.", "며칠 쓰니 벌써 헐거워졌어요.", "냄새가 심해서 며칠 환기시켰어요."],
  },
  electronics: {
    good: ["설정 없이 바로 연결돼서 편했어요.", "성능이 기대 이상이고 발열도 적어요.", "소리가 깨끗하고 배터리도 오래가요.", "작동이 빠르고 조작이 쉬워요."],
    mixed: ["성능은 무난해요. 설명서가 조금 불친절해요.", "쓸 만한데 소음이 조금 있어요."],
    bad: ["연결이 자꾸 끊겨서 불편해요.", "생각보다 발열이 심해요.", "배터리가 금방 닳아요."],
  },
  fashion: {
    good: ["핏이 예쁘고 소재가 부드러워요.", "사이즈가 딱 맞고 색이 사진 그대로예요.", "세탁해도 줄지 않고 형태가 잘 유지돼요.", "촉감이 좋아서 자주 손이 가요."],
    mixed: ["사이즈는 맞는데 소재가 조금 얇아요.", "색이 사진보다 살짝 진해요."],
    bad: ["한 번 빨았더니 보풀이 일었어요.", "사이즈가 생각보다 작아서 교환하고 싶어요.", "재봉이 풀려서 왔어요."],
  },
};

const CLOSERS: Record<Tier, string[]> = {
  good: ["배송도 빨랐어요.", "포장 상태도 좋았어요.", "가격 대비 만족해요.", "추천합니다.", "다음에도 이용할게요.", "선물용으로도 좋아 보여요."],
  mixed: ["배송은 빨랐어요.", "가격만 조금 더 낮으면 좋겠어요.", "그냥 평범해요.", "한 번 더 써 보고 판단할게요."],
  bad: ["배송은 빨랐지만 제품이 아쉬워요.", "문의해 볼 생각이에요.", "다음엔 신중하게 고를래요.", "개선되면 좋겠어요."],
};

const REPORT_REASONS = ["abuse", "abuse", "abuse", "spam", "spam", "spam", "unrelated", "unrelated", "privacy", "other"] as const;

/** from 이후 baseDate 안에서 1시간 이상 maxHours시간 이하로 늦춘 시각. baseDate까지 남은 시간이 없으면 from 그대로다. */
function later(prng: Prng, from: Date, maxHours: number, baseDate: Date): Date {
  const room = Math.floor((baseDate.getTime() - from.getTime()) / HOUR_MS);
  return room < 1 ? from : new Date(from.getTime() + prng.int(1, Math.min(maxHours, room)) * HOUR_MS);
}

function tierOf(rating: number): Tier {
  return rating >= 4 ? "good" : rating === 3 ? "mixed" : "bad";
}

function bodyOf(prng: Prng, candidate: Candidate, rating: number): string {
  const tier = tierOf(rating);
  const middle = BY_CATEGORY[candidate.category]?.[tier] ?? BY_CATEGORY.food?.[tier] ?? [];
  const parts = [prng.pick(OPENERS[tier]), prng.pick(middle)];
  if (prng.next() < 0.7) parts.push(prng.pick(CLOSERS[tier]));
  return parts.join(" ");
}

function shuffled<T>(prng: Prng, items: readonly T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = prng.int(0, index);
    const held = copy[index];
    const swapped = copy[other];
    if (held === undefined || swapped === undefined) throw new RangeError("섞을 항목이 없습니다");
    copy[index] = swapped;
    copy[other] = held;
  }
  return copy;
}

function usersOf(db: Database, role: "customer" | "admin"): SessionUser[] {
  const rows = db.prepare("SELECT id, email, name, role, phone, address FROM users WHERE role = ? ORDER BY id").all(role) as unknown as SessionUser[];
  return rows;
}

/** 이미 시드된 주문과 배송 기록 위에 리뷰·사진·신고·숨김을 만든다. 리뷰 서비스의 규칙(배송 완료, 기간, 한 줄에 하나)을 그대로 거친다. */
export function seedReviews(db: Database, services: Services, clock: SeedClock, baseDate: Date): void {
  const prng = new Prng(PRNG_SEED);
  const customers = usersOf(db, "customer");
  const admin = usersOf(db, "admin")[0];
  if (admin === undefined) throw new Error("관리자 계정이 없습니다");
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const demoEmails: readonly string[] = DEMO_ACCOUNTS.filter((account) => account.role === "customer").map((account) => account.email);
  const demoIds = new Set(customers.filter((customer) => demoEmails.includes(customer.email)).map((customer) => customer.id));

  const candidates = (
    db
      .prepare(
        `SELECT oi.id AS order_item_id, o.customer_id, p.base_key, p.image_path, c.slug AS category, oi.quantity,
                COALESCE(s.delivered_at, o.updated_at) AS delivered_at
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           JOIN products p ON p.id = oi.product_id
           JOIN categories c ON c.id = p.category_id
           LEFT JOIN shipments s ON s.order_id = o.id
          WHERE o.status = 'delivered'
          ORDER BY oi.id`,
      )
      .all() as unknown as CandidateRow[]
  )
    .map(
      (row): Candidate => ({
        orderItemId: row.order_item_id,
        customerId: row.customer_id,
        baseKey: row.base_key,
        imagePath: row.image_path,
        category: row.category,
        quantity: row.quantity,
        deliveredAt: new Date(row.delivered_at),
      }),
    )
    .filter((candidate) => !demoIds.has(candidate.customerId) || baseDate.getTime() - candidate.deliveredAt.getTime() >= DEMO_UNWRITTEN_DAYS * DAY_MS);

  const variantImages = new Map<string, string[]>();
  for (const row of db.prepare("SELECT base_key, image_path FROM products ORDER BY id").all() as unknown as { base_key: string; image_path: string }[]) {
    variantImages.set(row.base_key, [...(variantImages.get(row.base_key) ?? []), row.image_path]);
  }
  const imageBytes = new Map<string, Uint8Array>();
  const readImage = (imagePath: string): Uint8Array => {
    const cached = imageBytes.get(imagePath);
    if (cached !== undefined) return cached;
    const bytes = new Uint8Array(readFileSync(path.join(REPO_ROOT, "apps", "web", "public", imagePath)));
    imageBytes.set(imagePath, bytes);
    return bytes;
  };

  for (const candidate of shuffled(prng, candidates).slice(0, SEED_REVIEW_COUNT)) {
    const author = customerById.get(candidate.customerId);
    if (author === undefined) throw new Error(`고객 ${candidate.customerId}을(를) 찾을 수 없습니다`);
    const rating = prng.weightedIndex(RATING_WEIGHTS) + 1;
    const body = bodyOf(prng, candidate, rating);
    const writtenAt = later(prng, candidate.deliveredAt, (REVIEW_WINDOW_DAYS / 2) * 24, baseDate);

    const photoIds: number[] = [];
    if (prng.next() < PHOTO_REVIEW_RATE) {
      clock.set(new Date(writtenAt.getTime() - 60_000));
      const own = candidate.imagePath;
      const others = (variantImages.get(candidate.baseKey) ?? []).filter((image) => image !== own);
      for (const image of [own, ...others].slice(0, prng.int(1, 3))) {
        photoIds.push(services.reviews.uploadPhoto(author, { contentType: "image/webp", data: readImage(image) }));
      }
    }
    clock.set(writtenAt);
    const { review } = services.reviews.write(author, { orderItemId: candidate.orderItemId, rating, body, photoIds });

    if (prng.next() >= REPORTED_RATE) continue;
    let reportedAt = writtenAt;
    const reporters = shuffled(prng, customers.filter((customer) => customer.id !== author.id)).slice(0, prng.int(1, 3));
    for (const reporter of reporters) {
      reportedAt = later(prng, reportedAt, 72, baseDate);
      clock.set(reportedAt);
      services.reviews.report(reporter, review.id, prng.pick(REPORT_REASONS), undefined);
    }
    if (prng.next() < HIDDEN_AMONG_REPORTED) {
      clock.set(later(prng, reportedAt, 24, baseDate));
      services.reviews.setVisibility(admin, review.id, "hidden");
    }
  }
}
