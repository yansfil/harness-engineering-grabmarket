import type { Clock } from "@grabmarket/shared";
import { alimtalkFailure, type MessageChannel, type MessageRepository, type OutgoingMessage, type SentMessage } from "../domain/message.ts";

/** 고객에게 가는 채널. 운영 알림은 사내 방으로 간다. */
const CUSTOMER_CHANNELS: readonly MessageChannel[] = ["alimtalk", "sms"];

/**
 * 가짜 알림 채널. 보낸 것은 성공이든 실패든 발신함에 남는다.
 * 실패는 예외가 아니라 결과(result: failed)로 돌려주고, 보낸 쪽이 그 결과로 할 일을 정한다.
 */
export class MessagingService {
  readonly #messages: MessageRepository;
  readonly #clock: Clock;

  constructor(messages: MessageRepository, clock: Clock) {
    this.#messages = messages;
    this.#clock = clock;
  }

  send(message: OutgoingMessage): SentMessage {
    const failureReason = message.channel === "alimtalk" ? alimtalkFailure(message.to) : null;
    return this.#messages.insert({ ...message, result: failureReason === null ? "sent" : "failed", failureReason, createdAt: this.#clock.now() });
  }

  /** 고객 번호로 보낸 알림톡 · 문자(최신순). 상담원 문의 상세가 쓴다. */
  sentTo(phone: string, limit: number): SentMessage[] {
    return this.#messages.listTo(phone, CUSTOMER_CHANNELS, limit);
  }

  search(channel: MessageChannel, text: string | null, limit: number): { messages: SentMessage[]; counts: Record<MessageChannel, number> } {
    return { messages: this.#messages.search({ channel, text, limit }), counts: this.#messages.counts() };
  }
}
