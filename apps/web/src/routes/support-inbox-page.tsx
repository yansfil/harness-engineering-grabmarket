import {
  INQUIRY_CATEGORY_LABELS,
  type InboxQueryInput,
  type InboxResponse,
  type InboxStatusFilter,
  InquiryCategorySchema,
} from "@grabmarket/contracts";
import { Form, Link, type LoaderFunctionArgs, useLoaderData, useNavigate, useSearchParams } from "react-router";
import { callApi } from "../api/client.ts";
import { Icon } from "../components/icon.tsx";
import { InquiryBadge } from "../components/inquiry-badge.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Pager } from "../components/pager.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { formatShortTime } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";

const FILTER_KEYS = ["status", "category", "assignee", "q", "page"] as const;

/** 주소의 거르기 조건을 그대로 API에 넘긴다. 형식은 API가 검사한다(틀리면 실패 화면). */
function queryOf(params: URLSearchParams): InboxQueryInput {
  const query: Record<string, string> = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value !== null && value !== "") query[key] = value;
  }
  return query;
}

export function supportInboxLoader({ request }: LoaderFunctionArgs) {
  return { result: streamed(callApi("listInquiries", { query: queryOf(new URL(request.url).searchParams) })) };
}

/** 거르기 조건 하나를 바꾼 주소. 조건이 바뀌면 첫 쪽으로 돌아간다. */
function withParam(params: URLSearchParams, key: string, value: string | null): string {
  const next = new URLSearchParams(params);
  if (value === null || value === "" || value === "all") next.delete(key);
  else next.set(key, value);
  if (key !== "page") next.delete("page");
  const text = next.toString();
  return text === "" ? "/support" : `/support?${text}`;
}

export function SupportInboxPage() {
  const { result } = useLoaderData<typeof supportInboxLoader>();
  return (
    <Loaded
      resolve={result}
      failure="문의함을 불러오지 못했어요"
      skeleton={
        <div aria-hidden="true" className="flex flex-col gap-3">
          <Bone className="h-10 w-full max-w-200" />
          <Bone className="h-120 w-full" />
        </div>
      }
    >
      {(inbox) => <Inbox inbox={inbox} />}
    </Loaded>
  );
}

const STATUS_TABS: { value: InboxStatusFilter; label: (counts: InboxResponse["counts"]) => string }[] = [
  { value: "new", label: (counts) => `새 문의 ${counts.new.toLocaleString("ko-KR")}` },
  { value: "working", label: (counts) => `답변 중 ${counts.working.toLocaleString("ko-KR")}` },
  { value: "answered", label: () => "답변 완료" },
  { value: "all", label: () => "전체" },
];

/** 넓은 화면은 표처럼 칸을 맞추고, 좁은 화면은 내 주문 목록처럼 한 건을 세 줄로 쌓는다(상태 · 분류 · 시각 / 제목 / 고객 · 주문 · 담당). */
const rowGrid = "md:grid md:grid-cols-[6rem_6rem_minmax(0,1fr)_6rem_11rem_8rem_6rem] md:items-center md:gap-x-3";

const selectClass = "h-10 rounded-md border border-line bg-ground px-3 text-sm font-semibold text-ink";

function Inbox({ inbox }: { inbox: InboxResponse }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = params.get("status") ?? "all";
  const filtered = FILTER_KEYS.some((key) => key !== "page" && params.get(key) !== null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-2 text-xl leading-8 font-extrabold text-ink">문의함</h1>
        <nav aria-label="문의 상태" className="flex overflow-hidden rounded-md border border-ink">
          {STATUS_TABS.map((tab) => (
            <Link
              key={tab.value}
              to={withParam(params, "status", tab.value)}
              aria-current={status === tab.value ? "page" : undefined}
              className={`flex h-9.5 items-center border-l border-line px-4 text-sm font-bold whitespace-nowrap first:border-l-0 ${
                status === tab.value ? "bg-ink text-on-dark" : "bg-ground text-ink-2"
              }`}
            >
              {tab.label(inbox.counts)}
            </Link>
          ))}
        </nav>
        <label className="sr-only" htmlFor="inbox-category">
          분류
        </label>
        <select
          id="inbox-category"
          className={selectClass}
          value={params.get("category") ?? ""}
          onChange={(event) => void navigate(withParam(params, "category", event.target.value))}
        >
          <option value="">분류 전체</option>
          {InquiryCategorySchema.options.map((category) => (
            <option key={category} value={category}>
              {INQUIRY_CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="inbox-assignee">
          담당
        </label>
        <select
          id="inbox-assignee"
          className={selectClass}
          value={params.get("assignee") ?? "all"}
          onChange={(event) => void navigate(withParam(params, "assignee", event.target.value))}
        >
          <option value="all">담당 전체</option>
          <option value="me">나에게 배정</option>
          <option value="none">미배정</option>
        </select>
        <Form method="get" action="/support" role="search" className="flex h-10 w-full items-center gap-2 rounded-md border border-line bg-ground px-3 md:ml-auto md:w-80">
          {FILTER_KEYS.filter((key) => key !== "q" && key !== "page").map((key) => {
            const value = params.get(key);
            return value === null ? null : <input key={key} type="hidden" name={key} value={value} />;
          })}
          <Icon name="search" className="size-5 text-ink-3" />
          <label htmlFor="inbox-q" className="sr-only">
            주문번호나 고객 이름으로 찾기
          </label>
          <input
            id="inbox-q"
            name="q"
            type="search"
            defaultValue={params.get("q") ?? ""}
            placeholder="주문번호 · 고객 이름으로 찾기"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-3 focus:outline-none"
          />
        </Form>
      </div>

      <div className="mt-4 rounded-md border border-line bg-ground">
        {inbox.rows.length === 0 ? (
          <EmptyState
            title={filtered ? "조건에 맞는 문의가 없어요" : "아직 들어온 문의가 없어요"}
            hint={filtered ? "거르기 조건을 바꿔 보세요" : "고객이 1:1 문의를 남기면 여기에 나타나요"}
          >
            {filtered ? (
              <Link to="/support" className="text-sm font-bold text-ink underline underline-offset-2">
                조건 지우기
              </Link>
            ) : undefined}
          </EmptyState>
        ) : (
          <>
            <div className={`${rowGrid} hidden h-10 border-b border-line bg-canvas px-6 text-xs-plus text-ink-3 md:grid`}>
              <span>상태</span>
              <span>분류</span>
              <span>제목</span>
              <span>고객</span>
              <span>주문</span>
              <span>받은 시각</span>
              <span>담당</span>
            </div>
            <ul>
              {inbox.rows.map((row) => (
                <li key={row.id} className="border-t border-line first:border-t-0">
                  <Link
                    to={`/support/inquiries/${String(row.id)}`}
                    className={`${rowGrid} flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm hover:bg-accent-soft md:h-14 md:px-6 md:py-0`}
                  >
                    <span className="max-md:order-1">
                      <InquiryBadge status={row.status} />
                    </span>
                    <span className="text-ink-2 max-md:order-2">{INQUIRY_CATEGORY_LABELS[row.category]}</span>
                    <span className={`min-w-0 truncate text-ink max-md:order-4 max-md:w-full ${row.status === "new" ? "font-extrabold" : "font-semibold"}`}>{row.title}</span>
                    <span className="text-ink-2 max-md:order-5">{row.customerName}</span>
                    <span className="whitespace-nowrap text-ink-2 tabular-nums max-md:order-6">{row.orderNumber ?? "주문 없음"}</span>
                    <span className="text-ink-2 tabular-nums max-md:order-3 max-md:ml-auto max-md:text-xs-plus max-md:text-ink-3">{formatShortTime(row.createdAt)}</span>
                    <span className={`max-md:order-7 max-md:ml-auto ${row.assigneeName === null ? "text-ink-3" : "text-ink-2"}`}>
                      <span className="md:hidden">{row.assigneeName === null ? "" : "담당 "}</span>
                      {row.assigneeName ?? "미배정"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <Pager page={inbox.page} pageSize={inbox.pageSize} total={inbox.total} hrefFor={(page) => withParam(params, "page", String(page))} />
    </>
  );
}
