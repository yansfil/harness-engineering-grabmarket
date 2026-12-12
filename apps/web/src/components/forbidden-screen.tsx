import { LinkButton } from "./button.tsx";

/**
 * 역할이 맞지 않는 화면에 들어왔을 때(A5). area는 들어오려 한 화면, role은 지금 로그인한 계정의 역할이다.
 * 고객이면 내 주문으로, 상담원이면 상담원 화면으로 돌아가는 길을 준다.
 */
export function ForbiddenScreen({ area = "admin", role = "customer" }: { area?: "admin" | "support"; role?: "customer" | "agent" }) {
  return (
    <div className="mx-auto flex max-w-360 flex-col items-center gap-2 px-4 py-24 text-center">
      <span className="rounded-sm bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger">권한 없음</span>
      <h1 className="mt-2 text-3xl font-extrabold text-ink">{area === "admin" ? "이 화면은 관리자만 볼 수 있어요" : "이 화면은 상담원과 관리자만 볼 수 있어요"}</h1>
      {role === "customer" ? (
        <>
          <p className="text-base text-ink-2">
            지금은 고객 계정으로 로그인되어 있어요.
            <br />
            주문한 내용은 내 주문에서 볼 수 있어요.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <LinkButton to="/orders" variant="secondary" size="lg">
              내 주문 보기
            </LinkButton>
            <LinkButton to="/" size="lg">
              쇼핑 계속하기
            </LinkButton>
          </div>
        </>
      ) : (
        <>
          <p className="text-base text-ink-2">
            지금은 상담원 계정으로 로그인되어 있어요.
            <br />
            정산 · 쿠폰 · 배치 같은 운영 화면은 관리자만 열 수 있어요.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <LinkButton to="/support" size="lg">
              상담원 화면으로
            </LinkButton>
          </div>
        </>
      )}
    </div>
  );
}
