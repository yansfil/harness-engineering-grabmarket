// 가짜 택배사 목록과 송장 번호 규칙. 다른 파일을 가져오지 않는다(옛 공용 파일도 이 목록을 쓴다).

export interface Courier {
  code: string;
  name: string;
  /** 송장 번호 앞 두 글자 */
  prefix: string;
}

export const COURIERS: readonly Courier[] = [
  { code: "SB", name: "새벽택배(가상)", prefix: "SB" },
  { code: "HU", name: "한울택배(가상)", prefix: "HU" },
  { code: "DO", name: "다온택배(가상)", prefix: "DO" },
];

const TRACKING_NO = /^[A-Z]{2}-\d{4}-\d{4}-\d{4}$/;

export function findCourier(code: string): Courier | undefined {
  return COURIERS.find((courier) => courier.code === code);
}

/** 송장 번호 형식 검사: 택배사 앞글자와 맞아야 한다. 맞으면 null, 아니면 화면에 보일 이유. */
export function checkTrackingNo(courierCode: string, trackingNo: string): string | null {
  const no = trackingNo.trim().toUpperCase();
  const courier = findCourier(courierCode);
  if (courier === undefined) return "택배사를 골라 주세요.";
  if (!TRACKING_NO.test(no)) return "송장 번호는 SB-0000-0000-0000 형식이에요.";
  if (no.slice(0, 2) !== courier.prefix) return `${courier.name} 송장은 ${courier.prefix}로 시작해요.`;
  return null;
}
