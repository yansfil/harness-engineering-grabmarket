import type { Database } from "@grabmarket/db";
import { likeContains, selectAll } from "../../shared/infra/rows.ts";
import { MESSAGE_CHANNELS, type MessageChannel, type MessageRepository, type MessageResult, type MessageSearch, type SentMessage } from "../domain/message.ts";

interface MessageRow {
  id: number;
  channel: MessageChannel;
  recipient: string;
  template: string;
  body: string;
  result: MessageResult;
  failure_reason: string | null;
  sender: string;
  created_at: string;
}

function toMessage(row: MessageRow): SentMessage {
  return {
    id: row.id,
    channel: row.channel,
    to: row.recipient,
    template: row.template,
    body: row.body,
    result: row.result,
    failureReason: row.failure_reason,
    sender: row.sender,
    createdAt: new Date(row.created_at),
  };
}

export class SqliteMessageRepository implements MessageRepository {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  insert(message: Omit<SentMessage, "id">): SentMessage {
    const result = this.#db
      .prepare("INSERT INTO partner_messages (channel, recipient, template, body, result, failure_reason, sender, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(message.channel, message.to, message.template, message.body, message.result, message.failureReason, message.sender, message.createdAt.toISOString());
    return { ...message, id: Number(result.lastInsertRowid) };
  }

  search(search: MessageSearch): SentMessage[] {
    const pattern = search.text === null ? null : likeContains(search.text);
    const rows =
      pattern === null
        ? selectAll<MessageRow>(this.#db, `SELECT * FROM partner_messages WHERE channel = ? ORDER BY id DESC LIMIT ${String(search.limit)}`, search.channel)
        : selectAll<MessageRow>(
            this.#db,
            `SELECT * FROM partner_messages WHERE channel = ? AND (recipient LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT ${String(search.limit)}`,
            search.channel,
            pattern,
            pattern,
          );
    return rows.map(toMessage);
  }

  listTo(recipient: string, channels: readonly MessageChannel[], limit: number): SentMessage[] {
    if (channels.length === 0) return [];
    return selectAll<MessageRow>(
      this.#db,
      `SELECT * FROM partner_messages WHERE recipient = ? AND channel IN (${channels.map(() => "?").join(", ")}) ORDER BY created_at DESC, id DESC LIMIT ?`,
      recipient,
      ...channels,
      limit,
    ).map(toMessage);
  }

  counts(): Record<MessageChannel, number> {
    const rows = selectAll<{ channel: MessageChannel; n: number }>(this.#db, "SELECT channel, COUNT(*) AS n FROM partner_messages GROUP BY channel");
    const counts: Record<MessageChannel, number> = { alimtalk: 0, sms: 0, ops: 0 };
    for (const channel of MESSAGE_CHANNELS) counts[channel] = rows.find((row) => row.channel === channel)?.n ?? 0;
    return counts;
  }
}
