// 알림 채널 발신함: 알림톡 · 문자 · 운영 알림. 메일은 없다.

export type MessageChannel = "alimtalk" | "sms" | "ops";
export type MessageResult = "sent" | "failed";

export const MESSAGE_CHANNELS: readonly MessageChannel[] = ["alimtalk", "sms", "ops"];

/** 운영 알림이 가는 곳(사내 메신저의 운영 알림 방) */
export const OPS_ROOM = "#운영-알림";

export interface OutgoingMessage {
  channel: MessageChannel;
  /** 받는 번호. 운영 알림이면 방 이름 */
  to: string;
  /** 템플릿 이름(주문 접수, 배치 실패 등) */
  template: string;
  body: string;
  /** 보낸 곳: 어느 영역의 어떤 일 */
  sender: string;
}

export interface SentMessage extends OutgoingMessage {
  id: number;
  result: MessageResult;
  failureReason: string | null;
  createdAt: Date;
}

export interface MessageSearch {
  channel: MessageChannel;
  /** 받는 사람이나 내용의 일부 */
  text: string | null;
  limit: number;
}

export interface MessageRepository {
  insert(message: Omit<SentMessage, "id">): SentMessage;
  search(search: MessageSearch): SentMessage[];
  counts(): Record<MessageChannel, number>;
  /** 그 번호로 보낸 것(보낸 시각 최신순, limit건까지) */
  listTo(recipient: string, channels: readonly MessageChannel[], limit: number): SentMessage[];
}

/** 카카오톡을 쓰지 않는 번호(끝자리 0)는 알림톡이 실패한다. 보낼 수 있으면 null, 아니면 실패 이유. */
export function alimtalkFailure(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 0) return "번호가 비어 있어요";
  return digits.endsWith("0") ? "카카오톡 아님" : null;
}
