// 개발 모드 바깥 시스템 콘솔(/_partners): 가짜 결제사 · 택배사 · 알림 채널의 테스트 대시보드 흉내.
// 경로 표(router.tsx)가 개발 모드에서만 이 화면을 붙이고, API(/_partners/api)도 개발 모드에서만 열린다.
import {
  PARTNER_MESSAGE_CHANNEL_LABELS,
  PARTNER_PAYMENT_STATUS_LABELS,
  type PartnerMessage,
  type PartnerMessageChannel,
  PartnerMessageChannelSchema,
  type PartnerParcel,
  type PartnerPayment,
  type PartnerPaymentDetailResponse,
  type PartnerPaymentStatus,
} from "@grabmarket/contracts";
import { type ReactNode, useState } from "react";
import { Form, Link, type LoaderFunctionArgs, NavLink, Outlet, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { callApi, isApiError } from "../api/client.ts";
import { Button } from "../components/button.tsx";
import { Icon } from "../components/icon.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Bone, EmptyState, FailureState } from "../components/states.tsx";
import { krw } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";
import { useAsync } from "../lib/use-async.ts";

const SEOUL = "Asia/Seoul";

function seoulParts(iso: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: SEOUL,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

/** "11-23 09:52:40" */
function dayTime(iso: string): string {
  const p = seoulParts(iso);
  return `${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** "08:41:19.204" */
function preciseTime(iso: string): string {
  const p = seoulParts(iso);
  return `${p.hour}:${p.minute}:${p.second}.${p.fractionalSecond}`;
}

/** 오늘(한국 날짜) 0시의 ISO 시각과 "11-23" */
function seoulToday(): { from: string; label: string } {
  const p = seoulParts(new Date().toISOString());
  return { from: new Date(`${p.year}-${p.month}-${p.day}T00:00:00+09:00`).toISOString(), label: `${p.month}-${p.day}` };
}

function textQuery(url: URL): string | undefined {
  const q = url.searchParams.get("q")?.trim();
  return q === undefined || q === "" ? undefined : q;
}

/* ------------------------------------------------------------------ */
/* 머리와 탭                                                            */
/* ------------------------------------------------------------------ */

const TABS = [
  { to: "/_partners", label: "결제사 거래", end: true },
  { to: "/_partners/parcels", label: "택배사 송장", end: false },
  { to: "/_partners/outbox", label: "발신함", end: false },
];

export function PartnersLayout() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="bg-ink text-on-dark">
        <div className="mx-auto flex max-w-360 flex-wrap items-center gap-x-8 px-4 md:h-13 md:flex-nowrap md:px-8">
          <span className="flex h-13 shrink-0 items-center gap-3">
            <span className="text-lg font-extrabold">바깥 시스템 콘솔</span>
            <span className="rounded-sm bg-accent px-2 py-0.5 text-xs font-bold text-ink">개발 모드</span>
          </span>
          <nav aria-label="바깥 시스템" className="order-last flex h-11 w-full min-w-0 gap-7 overflow-x-auto md:order-none md:h-full md:w-auto">
            {TABS.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) => `relative flex h-full shrink-0 items-center px-1 text-sm ${isActive ? "font-extrabold text-on-dark" : "font-semibold text-line"}`}
              >
                {({ isActive }) => (
                  <>
                    {tab.label}
                    {isActive && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.75 bg-accent" />}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <p className="ml-auto hidden shrink-0 text-xs text-line lg:block">네트워크 밖으로 나가지 않아요 · {window.location.host}/_partners</p>
        </div>
      </header>
      <main className="mx-auto w-full max-w-360 px-4 py-4 md:px-8">
        <Outlet />
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 공통 조각                                                            */
/* ------------------------------------------------------------------ */

function SearchForm({ placeholder, children }: { placeholder: string; children?: ReactNode }) {
  const [params] = useSearchParams();
  return (
    <Form method="get" role="search" className="flex w-full min-w-0 items-center gap-3 md:w-auto">
      <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-ground px-3 md:w-80 md:flex-none">
        <Icon name="search" className="size-5 shrink-0 text-ink-3" />
        <span className="sr-only">찾기</span>
        <input name="q" defaultValue={params.get("q") ?? ""} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3" />
      </label>
      {children}
    </Form>
  );
}

/** 화면 위 한 줄: 왼쪽 찾기 · 걸러 보기, 오른쪽 건수 */
function Toolbar({ children, counts }: { children: ReactNode; counts: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      {children}
      {counts !== null && <p className="text-sm text-ink-2">{counts}</p>}
    </div>
  );
}

function TableSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 rounded-md border border-line bg-ground p-4">
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <Bone key={index} className="h-9 w-full" />
      ))}
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <aside className="flex flex-col gap-4 rounded-md border border-line bg-ground p-6">{children}</aside>;
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-2">{label}</dt>
          <dd className="min-w-0 break-all text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Truncated({ shown }: { shown: number }) {
  return <p className="border-t border-line px-4 py-3 text-xs text-ink-3">최신 {shown}건까지만 보여요. 찾기로 좁혀 보세요.</p>;
}

const th = "px-4 font-normal";
const rowClass = (selected: boolean) => `h-12 cursor-pointer border-t border-line ${selected ? "bg-accent-soft" : "hover:bg-canvas"}`;

/* ------------------------------------------------------------------ */
/* 결제사 거래                                                          */
/* ------------------------------------------------------------------ */

const PAYMENT_TONES: Record<PartnerPaymentStatus, string> = {
  approved: "bg-status-delivered-bg text-status-delivered-text",
  partially_cancelled: "bg-status-preparing-bg text-status-preparing-text",
  cancelled: "bg-status-paid-bg text-status-paid-text",
};

function PaymentBadge({ status }: { status: PartnerPaymentStatus }) {
  return <span className={`inline-flex h-5 items-center rounded-sm px-2 text-xs font-bold whitespace-nowrap ${PAYMENT_TONES[status]}`}>{PARTNER_PAYMENT_STATUS_LABELS[status]}</span>;
}

export function partnerPaymentsLoader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const today = url.searchParams.get("today") === "1" ? seoulToday() : null;
  return { result: streamed(callApi("listPartnerPayments", { query: { q: textQuery(url), from: today?.from } })), today: today !== null };
}

export function PartnerPaymentsPage() {
  const { result, today } = useLoaderData<typeof partnerPaymentsLoader>();
  const toolbar = (counts: ReactNode) => (
    <Toolbar counts={counts}>
      <SearchForm placeholder="주문번호 · 거래 번호">
        <button
          type="submit"
          name={today ? undefined : "today"}
          value="1"
          aria-pressed={today}
          className={`inline-flex h-10 shrink-0 items-center rounded-md border px-4 text-sm font-bold whitespace-nowrap ${today ? "border-ink bg-ink text-on-dark" : "border-line bg-ground text-ink"}`}
        >
          오늘 {seoulToday().label}
        </button>
      </SearchForm>
    </Toolbar>
  );
  return (
    <Loaded resolve={result} failure="결제사 거래를 불러오지 못했어요" skeleton={<>{toolbar(null)}<TableSkeleton /></>}>
      {({ payments, counts, truncated }) => (
        <>
          {toolbar(
            <>
              거래 <b className="text-ink">{counts.total.toLocaleString("ko-KR")}</b> · 승인 <b className="text-ink">{counts.approved.toLocaleString("ko-KR")}</b> · 부분 취소{" "}
              <b className="text-ink">{counts.partiallyCancelled.toLocaleString("ko-KR")}</b> · 취소 <b className="text-ink">{counts.cancelled.toLocaleString("ko-KR")}</b>
            </>,
          )}
          <PaymentsView key={payments.map((payment) => payment.id).join(",")} payments={payments} truncated={truncated} />
        </>
      )}
    </Loaded>
  );
}

function PaymentsView({ payments, truncated }: { payments: PartnerPayment[]; truncated: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(payments[0]?.id ?? null);
  if (payments.length === 0) {
    return (
      <div className="rounded-md border border-line bg-ground">
        <EmptyState title="결제사 거래가 없어요" hint="주문서에서 결제하면 여기에 거래가 생겨요" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_27.5rem] lg:items-start">
      <div className="overflow-x-auto rounded-md border border-line bg-ground">
        <table className="w-full min-w-180 border-collapse text-left text-sm">
          <thead>
            <tr className="h-10 bg-canvas text-xs-plus text-ink-2">
              <th scope="col" className={th}>거래 번호</th>
              <th scope="col" className={th}>시각</th>
              <th scope="col" className={th}>주문</th>
              <th scope="col" className={`${th} text-right`}>금액</th>
              <th scope="col" className={th}>상태</th>
              <th scope="col" className={th}>웹훅</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((payment) => (
              <tr
                key={payment.id}
                aria-selected={payment.id === selectedId}
                className={rowClass(payment.id === selectedId)}
                onClick={() => {
                  setSelectedId(payment.id);
                }}
              >
                <td className="px-4 font-mono text-xs-plus text-ink">
                  <button type="button" className="text-left" onClick={() => { setSelectedId(payment.id); }}>
                    {payment.id}
                  </button>
                </td>
                <td className="px-4 whitespace-nowrap text-ink-2">{dayTime(payment.approvedAt)}</td>
                <td className="px-4 whitespace-nowrap text-ink-2">{payment.orderNumber}</td>
                <td className="px-4 text-right font-bold whitespace-nowrap text-ink">{krw(payment.amount)}</td>
                <td className="px-4">
                  <PaymentBadge status={payment.status} />
                </td>
                <td className="px-4 text-ink-3">{payment.webhookCount}회</td>
              </tr>
            ))}
          </tbody>
        </table>
        {truncated && <Truncated shown={payments.length} />}
      </div>
      {selectedId !== null && <PaymentPanel key={selectedId} paymentId={selectedId} />}
    </div>
  );
}

function PaymentPanel({ paymentId }: { paymentId: string }) {
  const [attempt, setAttempt] = useState(0);
  const loaded = useAsync(`${paymentId}#${String(attempt)}`, () => callApi("getPartnerPayment", { params: { paymentId } }));
  if (loaded.status === "loading" || loaded.status === "idle") {
    return (
      <Panel>
        <Bone className="h-6 w-48" />
        <Bone className="h-24 w-full" />
      </Panel>
    );
  }
  if (loaded.status === "error") {
    return (
      <Panel>
        <FailureState
          title="거래를 불러오지 못했어요"
          hint={isApiError(loaded.error) ? loaded.error.message : undefined}
          onRetry={() => {
            setAttempt((value) => value + 1);
          }}
        />
      </Panel>
    );
  }
  return <PaymentDetail initial={loaded.data} />;
}

function PaymentDetail({ initial }: { initial: PartnerPaymentDetailResponse }) {
  const revalidator = useRevalidator();
  const [detail, setDetail] = useState(initial);
  const [busy, setBusy] = useState<"resend" | "cancel" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { payment } = detail;
  const remaining = payment.amount - payment.cancelledAmount;

  async function act(kind: "resend" | "cancel"): Promise<void> {
    setBusy(kind);
    setNotice(null);
    try {
      if (kind === "resend") {
        const result = await callApi("resendPartnerWebhook", { params: { paymentId: payment.id } });
        setDetail(result.detail);
        setNotice({ tone: "ok", text: `웹훅 ${result.type}을 다시 보냈어요 · 응답 ${String(result.responseStatus)}` });
      } else {
        setDetail(await callApi("cancelPartnerPayment", { params: { paymentId: payment.id } }));
        setNotice({ tone: "ok", text: `${krw(remaining)}을 취소했어요` });
      }
      await revalidator.revalidate();
    } catch (error) {
      setNotice({ tone: "error", text: isApiError(error) ? error.message : "처리하지 못했어요. 다시 시도해 주세요" });
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <Panel>
      <div className="flex items-center gap-2">
        <h2 className="font-mono text-sm font-bold text-ink">{payment.id}</h2>
        <PaymentBadge status={payment.status} />
      </div>
      <Facts
        rows={[
          ["주문", payment.orderNumber],
          ["금액", <b key="amount" className="text-base">{krw(payment.amount)}</b>],
          ...(payment.cancelledAmount > 0 ? ([["취소 금액", krw(payment.cancelledAmount)]] as [string, ReactNode][]) : []),
          ["수단", payment.cardLabel],
          ["멱등 키", <span key="key" className="font-mono text-xs-plus">{detail.idempotencyKey}</span>],
        ]}
      />
      <section aria-labelledby="payment-logs" className="flex flex-col gap-2">
        <h3 id="payment-logs" className="text-sm font-extrabold text-ink">
          기록
        </h3>
        <ol className="flex flex-col gap-3 border-l-2 border-line py-1 pl-3">
          {detail.logs.map((log, index) => (
            <li key={`${log.at}-${String(index)}`} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 text-sm">
              <span className="font-mono text-xs text-ink-3">{preciseTime(log.at)}</span>
              <span className="text-ink">{log.message}</span>
            </li>
          ))}
        </ol>
      </section>
      {notice !== null && (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-sm px-3 py-2 text-xs-plus font-bold ${notice.tone === "error" ? "bg-danger-soft text-danger" : "bg-status-delivered-bg text-status-delivered-text"}`}>
          {notice.text}
        </p>
      )}
      {confirming ? (
        <div className="flex flex-col gap-2 rounded-md border border-danger p-3">
          <p className="text-sm text-ink">
            남은 <b>{krw(remaining)}</b>을 모두 취소할까요? 되돌릴 수 없어요.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => { setConfirming(false); }}>
              그만두기
            </Button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void act("cancel")}
              className="inline-flex h-8 items-center justify-center rounded-md bg-danger text-xs-plus font-bold text-on-dark disabled:bg-soldout-bg disabled:text-ink-3"
            >
              {busy === "cancel" ? "취소하는 중" : "결제 취소"}
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="sm" className="h-10" disabled={busy !== null} onClick={() => void act("resend")}>
            {busy === "resend" ? "보내는 중" : "웹훅 다시 보내기"}
          </Button>
          <button
            type="button"
            disabled={busy !== null || remaining === 0}
            onClick={() => {
              setConfirming(true);
            }}
            className="inline-flex h-10 items-center justify-center rounded-md border border-danger bg-ground text-xs-plus font-bold text-danger disabled:border-layer-edge disabled:text-ink-3"
          >
            {remaining === 0 ? "취소됨" : "결제 취소"}
          </button>
        </div>
      )}
      <p className="text-xs text-ink-3">실제 돈은 오가지 않아요. 키는 .env의 sk_test 값이고, 같은 일을 MCP 도구로도 할 수 있어요.</p>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* 택배사 송장                                                          */
/* ------------------------------------------------------------------ */

export function partnerParcelsLoader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  return { result: streamed(callApi("listPartnerParcels", { query: { q: textQuery(url) } })) };
}

export function PartnerParcelsPage() {
  const { result } = useLoaderData<typeof partnerParcelsLoader>();
  const toolbar = (counts: ReactNode) => (
    <Toolbar counts={counts}>
      <SearchForm placeholder="송장 번호 · 주문번호" />
    </Toolbar>
  );
  return (
    <Loaded resolve={result} failure="택배사 송장을 불러오지 못했어요" skeleton={<>{toolbar(null)}<TableSkeleton /></>}>
      {({ parcels, total, truncated }) => (
        <>
          {toolbar(
            <>
              송장 <b className="text-ink">{total.toLocaleString("ko-KR")}</b>
            </>,
          )}
          <ParcelsView key={parcels.map((parcel) => parcel.trackingNo).join(",")} parcels={parcels} truncated={truncated} />
        </>
      )}
    </Loaded>
  );
}

function StepBadge({ parcel }: { parcel: PartnerParcel }) {
  const tone = parcel.delivered ? "bg-status-delivered-bg text-status-delivered-text" : "bg-status-shipping-bg text-status-shipping-text";
  return <span className={`inline-flex h-5 items-center rounded-sm px-2 text-xs font-bold whitespace-nowrap ${tone}`}>{parcel.currentStep}</span>;
}

function ParcelsView({ parcels, truncated }: { parcels: PartnerParcel[]; truncated: boolean }) {
  const [selected, setSelected] = useState<PartnerParcel | null>(parcels[0] ?? null);
  if (parcels.length === 0) {
    return (
      <div className="rounded-md border border-line bg-ground">
        <EmptyState title="등록된 송장이 없어요" hint="관리자 배송 화면에서 송장을 등록하면 여기에 생겨요" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_27.5rem] lg:items-start">
      <div className="overflow-x-auto rounded-md border border-line bg-ground">
        <table className="w-full min-w-180 border-collapse text-left text-sm">
          <thead>
            <tr className="h-10 bg-canvas text-xs-plus text-ink-2">
              <th scope="col" className={th}>송장 번호</th>
              <th scope="col" className={th}>택배사</th>
              <th scope="col" className={th}>주문</th>
              <th scope="col" className={th}>등록 시각</th>
              <th scope="col" className={th}>지금 단계</th>
            </tr>
          </thead>
          <tbody>
            {parcels.map((parcel) => (
              <tr
                key={parcel.trackingNo}
                aria-selected={parcel.trackingNo === selected?.trackingNo}
                className={rowClass(parcel.trackingNo === selected?.trackingNo)}
                onClick={() => {
                  setSelected(parcel);
                }}
              >
                <td className="px-4 font-mono text-xs-plus text-ink">
                  <button type="button" className="text-left" onClick={() => { setSelected(parcel); }}>
                    {parcel.trackingNo}
                  </button>
                </td>
                <td className="px-4 whitespace-nowrap text-ink-2">{parcel.courierName}</td>
                <td className="px-4 whitespace-nowrap text-ink-2">{parcel.orderNumber}</td>
                <td className="px-4 whitespace-nowrap text-ink-2">{dayTime(parcel.registeredAt)}</td>
                <td className="px-4">
                  <StepBadge parcel={parcel} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {truncated && <Truncated shown={parcels.length} />}
      </div>
      {selected !== null && (
        <Panel>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-sm font-bold text-ink">{selected.trackingNo}</h2>
            <StepBadge parcel={selected} />
          </div>
          <Facts
            rows={[
              ["택배사", selected.courierName],
              ["주문", selected.orderNumber],
            ]}
          />
          <ol className="flex flex-col gap-3 border-l-2 border-line py-1 pl-3">
            {selected.events.map((event) => (
              <li key={event.title} className={`grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 text-sm ${event.done ? "" : "text-ink-3"}`}>
                <span className="font-mono text-xs text-ink-3">{event.done ? dayTime(event.at) : "예정"}</span>
                <span>
                  <span className={event.done ? "font-bold text-ink" : ""}>{event.title}</span> · {event.location}
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 발신함                                                              */
/* ------------------------------------------------------------------ */

const CHANNELS = PartnerMessageChannelSchema.options;

export function partnerOutboxLoader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const parsed = PartnerMessageChannelSchema.safeParse(url.searchParams.get("channel"));
  const channel: PartnerMessageChannel = parsed.success ? parsed.data : "alimtalk";
  return { result: streamed(callApi("listPartnerMessages", { query: { channel, q: textQuery(url) } })), channel };
}

export function PartnerOutboxPage() {
  const { result, channel } = useLoaderData<typeof partnerOutboxLoader>();
  const note = channel === "alimtalk" ? "카카오톡을 쓰지 않는 번호(끝자리 0)는 알림톡이 실패해요" : null;
  return (
    <Loaded resolve={result} failure="발신함을 불러오지 못했어요" skeleton={<><Toolbar counts={null}><Bone className="h-10 w-80" /></Toolbar><TableSkeleton /></>}>
      {({ messages, counts, truncated }) => (
        <>
          <Toolbar counts={note}>
            <nav aria-label="채널" className="inline-flex overflow-hidden rounded-md border border-ink">
              {CHANNELS.map((item) => (
                <Link
                  key={item}
                  to={`/_partners/outbox?channel=${item}`}
                  aria-current={item === channel ? "page" : undefined}
                  className={`flex h-10 items-center px-4 text-sm font-bold whitespace-nowrap ${item === channel ? "bg-ink text-on-dark" : "bg-ground text-ink"} ${item === "alimtalk" ? "" : "border-l border-ink"}`}
                >
                  {PARTNER_MESSAGE_CHANNEL_LABELS[item]} {counts[item].toLocaleString("ko-KR")}
                </Link>
              ))}
            </nav>
          </Toolbar>
          <OutboxView key={`${channel}:${messages.map((message) => message.id).join(",")}`} channel={channel} messages={messages} truncated={truncated} />
        </>
      )}
    </Loaded>
  );
}

function ResultBadge({ message }: { message: PartnerMessage }) {
  if (message.result === "sent") return <span className="inline-flex h-5 items-center rounded-sm bg-status-delivered-bg px-2 text-xs font-bold text-status-delivered-text">보냄</span>;
  return <span className="inline-flex h-5 items-center rounded-sm bg-danger-soft px-2 text-xs font-bold whitespace-nowrap text-danger">실패 · {message.failureReason ?? "이유 없음"}</span>;
}

function OutboxView({ channel, messages, truncated }: { channel: PartnerMessageChannel; messages: PartnerMessage[]; truncated: boolean }) {
  const [selected, setSelected] = useState<PartnerMessage | null>(messages[0] ?? null);
  if (messages.length === 0) {
    return (
      <div className="rounded-md border border-line bg-ground">
        <EmptyState title={`보낸 ${PARTNER_MESSAGE_CHANNEL_LABELS[channel]}이 없어요`} hint="알림을 보내면 여기에 남아요" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:items-start">
      <div className="overflow-x-auto rounded-md border border-line bg-ground">
        <table className="w-full min-w-180 table-fixed border-collapse text-left text-sm">
          <colgroup>
            <col className="w-34" />
            <col className="w-36" />
            <col className="w-28" />
            <col />
            <col className="w-40" />
          </colgroup>
          <thead>
            <tr className="h-10 bg-canvas text-xs-plus text-ink-2">
              <th scope="col" className={th}>시각</th>
              <th scope="col" className={th}>받는 사람</th>
              <th scope="col" className={th}>템플릿</th>
              <th scope="col" className={th}>내용</th>
              <th scope="col" className={th}>결과</th>
            </tr>
          </thead>
          <tbody>
            {messages.map((message) => (
              <tr
                key={message.id}
                aria-selected={message.id === selected?.id}
                className={rowClass(message.id === selected?.id)}
                onClick={() => {
                  setSelected(message);
                }}
              >
                <td className="px-4 whitespace-nowrap text-ink-2">{dayTime(message.createdAt)}</td>
                <td className="px-4 whitespace-nowrap text-ink">
                  <button type="button" className="text-left" onClick={() => { setSelected(message); }}>
                    {message.to}
                  </button>
                </td>
                <td className="truncate px-4 text-ink">{message.template}</td>
                <td className="truncate px-4 text-ink-2">{message.body}</td>
                <td className="px-4">
                  <ResultBadge message={message} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {truncated && <Truncated shown={messages.length} />}
      </div>
      {selected !== null && (
        <Panel>
          <h2 className="text-sm font-extrabold text-ink">미리보기 · {selected.template}</h2>
          <div className="flex flex-col gap-2 rounded-md bg-accent-soft p-4 text-sm text-ink">
            <p className="font-extrabold">{channel === "ops" ? "운영 알림" : "그랩마켓"}</p>
            <p className="whitespace-pre-line break-words">{selected.body}</p>
          </div>
          <Facts
            rows={[
              ["받는 사람", selected.to],
              ["보낸 곳", selected.sender],
              ["결과", <ResultBadge key="result" message={selected} />],
            ]}
          />
        </Panel>
      )}
    </div>
  );
}
