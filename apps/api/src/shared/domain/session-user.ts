/** customer 고객, agent 상담원, admin 운영자 */
export type UserRole = "customer" | "agent" | "admin";

/** 상담원 화면을 여는 역할(상담원 · 운영자) */
export function isStaff(user: { role: UserRole }): boolean {
  return user.role === "agent" || user.role === "admin";
}

/** 로그인한 사용자. 세션에서 읽어 요청마다 붙는다. 고객 ID는 이 값에서만 얻는다. */
export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  phone: string | null;
  address: string | null;
}
