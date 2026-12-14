import type { SupportSummaryResponse } from "@grabmarket/contracts";
import { Suspense } from "react";
import { Await, Form, Link, Navigate, NavLink, Outlet, useLoaderData, useLocation } from "react-router";
import { callApi } from "../api/client.ts";
import { ForbiddenScreen } from "../components/forbidden-screen.tsx";
import { SiteHeader } from "../components/site-header.tsx";
import { loginPath } from "../lib/login-path.ts";
import { streamed } from "../lib/streamed.ts";
import { useRootData } from "../state/root-data.ts";

/** 머리 메뉴의 숫자(새 문의 · 리뷰 신고 처리 대기). 답변이나 신고 처리 뒤 다시 불러오면 함께 바뀐다. */
export function supportLayoutLoader() {
  return { summary: streamed(callApi("getSupportSummary")) };
}

/** /support 아래의 문지기. 로그인 전이면 로그인으로, 고객이면 권한 없음, 상담원과 운영자는 상담원 화면을 본다. */
export function SupportGuard() {
  const { user } = useRootData();
  const location = useLocation();
  if (user === null) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (user.role === "customer") {
    return (
      <div className="min-h-dvh bg-canvas">
        <SiteHeader mobileCategories={false} />
        <main>
          <ForbiddenScreen area="support" role="customer" />
        </main>
      </div>
    );
  }
  return <SupportLayout name={user.name} role={user.role} />;
}

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex h-full shrink-0 items-center gap-1.5 px-1 text-base ${isActive ? "font-extrabold text-ink" : "font-semibold text-ink-2"}`;

type CountKey = keyof SupportSummaryResponse;

const TABS: { to: string; label: string; end: boolean; count: CountKey | null }[] = [
  { to: "/support", label: "문의함", end: false, count: "newInquiries" },
  { to: "/support/templates", label: "답변 템플릿", end: true, count: null },
  { to: "/support/reviews", label: "리뷰 신고", end: true, count: "pendingReviewReports" },
];

function SupportLayout({ name, role }: { name: string; role: "agent" | "admin" }) {
  const { summary } = useLoaderData<typeof supportLayoutLoader>();
  const location = useLocation();
  // 문의함 탭은 문의 상세(/support/inquiries/…)에서도 켜져 있다. 템플릿 · 리뷰 신고 화면에서는 꺼진다.
  const inboxActive = location.pathname === "/support" || location.pathname.startsWith("/support/inquiries");
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="border-b border-line bg-ground">
        <div className="mx-auto flex max-w-360 flex-wrap items-center gap-x-8 px-4 md:h-16 md:flex-nowrap md:px-8">
          <span className="flex h-14 shrink-0 items-center gap-2 md:h-auto">
            <span className="text-3xl leading-9 font-black tracking-tighter text-ink">그랩마켓</span>
            <span className="rounded-sm bg-accent px-2 py-0.5 text-xs font-bold text-ink">{role === "agent" ? "상담원" : "관리자"}</span>
          </span>
          <nav aria-label="상담원 메뉴" className="order-last flex h-11 w-full min-w-0 gap-6 overflow-x-auto md:order-none md:h-full md:w-auto">
            {TABS.map((tab) => (
              <NavLink key={tab.to} to={tab.to} end={tab.end} className={tab.to === "/support" ? () => tabClass({ isActive: inboxActive }) : tabClass}>
                {({ isActive }) => {
                  const active = tab.to === "/support" ? inboxActive : isActive;
                  return (
                    <>
                      {tab.label}
                      {tab.count !== null && <TabCount summary={summary} countKey={tab.count} />}
                      {active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.75 bg-accent" />}
                    </>
                  );
                }}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-4 text-sm font-semibold text-ink-2">
            {role === "admin" && (
              <Link to="/admin/orders" className="text-ink-2">
                관리자 화면
              </Link>
            )}
            <span className="hidden md:inline">
              {role === "agent" ? "상담원" : "관리자"} {name}
            </span>
            <Form method="post" action="/logout">
              <button type="submit" className="text-ink-2">
                로그아웃
              </button>
            </Form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-360 px-4 py-6 md:px-8">
        <Outlet />
      </main>
    </div>
  );
}

/** 탭 옆 숫자. 0이거나 아직 못 읽었으면 숫자를 두지 않는다. */
function TabCount({ summary, countKey }: { summary: Promise<SupportSummaryResponse>; countKey: CountKey }) {
  return (
    <Suspense fallback={null}>
      <Await resolve={summary} errorElement={null}>
        {(data: SupportSummaryResponse) =>
          data[countKey] > 0 ? <span className="rounded-pill bg-canvas px-1.5 text-xs leading-5 font-bold text-ink tabular-nums">{data[countKey].toLocaleString("ko-KR")}</span> : null
        }
      </Await>
    </Suspense>
  );
}
