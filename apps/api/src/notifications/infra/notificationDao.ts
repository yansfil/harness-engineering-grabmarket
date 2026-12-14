// 알림·알림 대기열 표
import { all, insert, one, run } from "../../legacy/legacyUtils.ts";

export function insertQueue(row: any): number {
  return insert("notification_queue", row);
}

export function findQueue(id: any): any {
  return one("SELECT * FROM notification_queue WHERE id = ?", Number(id));
}

export function dueQueue(atIso: string, limit: number): any[] {
  return all("SELECT * FROM notification_queue WHERE state = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at, id LIMIT ?", atIso, limit);
}

export function listQueue(states: string[], limit: number): any[] {
  const marks = states.map(() => "?").join(", ");
  return all(
    "SELECT q.*, u.name AS user_name, u.email AS user_email FROM notification_queue q JOIN users u ON u.id = q.user_id WHERE q.state IN (" +
      marks +
      ") ORDER BY CASE q.state WHEN 'failed' THEN 0 ELSE 1 END, q.scheduled_at DESC, q.id DESC LIMIT ?",
    ...states,
    limit,
  );
}

export function countQueue(): any {
  const rows = all("SELECT state, COUNT(*) AS n FROM notification_queue GROUP BY state");
  const out: any = { pending: 0, sent: 0, failed: 0, cancelled: 0 };
  for (const r of rows) out[r.state] = Number(r.n);
  return out;
}

export function markSent(id: any, notificationId: any, atIso: string): void {
  run("UPDATE notification_queue SET state = 'sent', attempts = attempts + 1, sent_at = ?, notification_id = ?, last_error = NULL WHERE id = ?", atIso, notificationId, Number(id));
}

export function markAttemptFailed(id: any, error: string, nextAtIso: string, finalFail: boolean): void {
  run(
    "UPDATE notification_queue SET attempts = attempts + 1, last_error = ?, scheduled_at = ?, state = ? WHERE id = ?",
    error,
    nextAtIso,
    finalFail ? "failed" : "pending",
    Number(id),
  );
}

/** 알림함에는 넣었지만 알림톡이 실패했다. 같은 번호로는 다시 해도 실패하므로 바로 실패로 둔다 */
export function markChannelFailed(id: any, notificationId: any, error: string): void {
  run("UPDATE notification_queue SET state = 'failed', attempts = attempts + 1, last_error = ?, notification_id = ? WHERE id = ?", error, notificationId, Number(id));
}

/** 알림톡을 보낼 고객 번호(없으면 null) */
export function phoneOf(userId: any): string | null {
  const row = one("SELECT phone FROM users WHERE id = ?", Number(userId));
  return row && row.phone ? String(row.phone) : null;
}

export function resetForRetry(id: any, atIso: string): void {
  run("UPDATE notification_queue SET state = 'pending', attempts = 0, last_error = NULL, scheduled_at = ? WHERE id = ?", atIso, Number(id));
}

export function insertNotification(row: any): number {
  return insert("notifications", row);
}

export function listNotifications(userId: any, unreadOnly: boolean, limit: number): any[] {
  return all(
    "SELECT * FROM notifications WHERE user_id = ?" + (unreadOnly ? " AND read_at IS NULL" : "") + " ORDER BY created_at DESC, id DESC LIMIT ?",
    Number(userId),
    limit,
  );
}

export function unreadCount(userId: any): number {
  const row = one("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", Number(userId));
  return row ? Number(row.n) : 0;
}

export function markRead(userId: any, id: any, atIso: string): number {
  return Number(run("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL", atIso, Number(id), Number(userId)).changes);
}

export function markAllRead(userId: any, atIso: string): number {
  return Number(run("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", atIso, Number(userId)).changes);
}

export function userHasLogin(userId: any): boolean {
  const row = one("SELECT password_hash FROM users WHERE id = ?", Number(userId));
  return !!row && row.password_hash != null;
}

export function cancelQueue(id: any, atIso: string): number {
  return Number(run("UPDATE notification_queue SET state = 'cancelled', last_error = '관리자가 보내지 않기로 했어요', sent_at = ? WHERE id = ? AND state IN ('pending', 'failed')", atIso, Number(id)).changes);
}

export function failedIds(limit: number): number[] {
  return all("SELECT id FROM notification_queue WHERE state = 'failed' ORDER BY id LIMIT ?", limit).map((r: any) => Number(r.id));
}

export function countByTypeSince(sinceIso: string): any[] {
  return all("SELECT type, state, COUNT(*) AS n FROM notification_queue WHERE created_at >= ? GROUP BY type, state", sinceIso);
}
