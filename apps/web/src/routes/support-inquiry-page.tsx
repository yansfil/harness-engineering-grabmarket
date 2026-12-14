import {
  ANSWER_BODY_MAX,
  fillTemplate,
  INQUIRY_CATEGORY_LABELS,
  type InquiryDetailResponse,
  InquiryCategorySchema,
  InquiryParamsSchema,
  type ReplyTemplate,
  type SupportMessage,
} from "@grabmarket/contracts";
import { type ReactNode, useState } from "react";
import { Link, type LoaderFunctionArgs, useLoaderData, useRevalidator } from "react-router";
import { type ApiError, callApi, isApiError } from "../api/client.ts";
import { Button } from "../components/button.tsx";
import { Icon, type IconName } from "../components/icon.tsx";
import { InquiryBadge } from "../components/inquiry-badge.tsx";
import { InquiryPhotos } from "../components/inquiry-photos.tsx";
import { Loaded } from "../components/loaded.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { StatusBadge } from "../components/status-badge.tsx";
import { formatDate, formatShortTime, krw } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";
import { useRootData } from "../state/root-data.ts";
import { summarize } from "./orders-pages.tsx";

export function supportInquiryLoader({ params }: LoaderFunctionArgs) {
  const { inquiryId } = InquiryParamsSchema.parse(params);
  return { result: streamed(Promise.all([callApi("getInquiry", { params: { inquiryId } }), callApi("listReplyTemplates")])) };
}

export function SupportInquiryPage() {
  const { result } = useLoaderData<typeof supportInquiryLoader>();
  return (
    <>
      <Link to="/support" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-2">
        <Icon name="chevronLeft" className="size-4" />
        문의함
      </Link>
      <Loaded
        resolve={result}
        failure="문의를 불러오지 못했어요"
        notFound={<EmptyState title="문의를 찾을 수 없어요" hint="지워졌거나 주소가 바뀌었어요" />}
        skeleton={
          <div aria-hidden="true" className="mt-3 grid gap-6 md:grid-cols-[minmax(0,1fr)_28rem]">
            <Bone className="h-96 w-full" />
            <Bone className="h-160 w-full" />
          </div>
        }
      >
        {([detail, { templates }]) => <InquiryDetail key={detail.inquiry.id} detail={detail} templates={templates} />}
      </Loaded>
    </>
  );
}

function InquiryDetail({ detail, templates }: { detail: InquiryDetailResponse; templates: ReplyTemplate[] }) {
  const { inquiry, customer, order } = detail;
  const { user } = useRootData();
  const revalidator = useRevalidator();
  const [assigning, setAssigning] = useState<"idle" | "busy" | "failed">("idle");
  // 답변을 보낸 뒤 다시 불러오면 답변 쓰기 칸이 보낸 답변으로 바뀐다. 보냈다는 안내는 그 뒤에도 남겨 둔다.
  const [sent, setSent] = useState<{ repeated: boolean } | undefined>(undefined);
  const mine = user !== null && inquiry.assignee?.id === user.id;

  async function assign() {
    setAssigning("busy");
    try {
      await callApi("assignInquiry", { params: { inquiryId: inquiry.id } });
      setAssigning("idle");
      await revalidator.revalidate();
    } catch (error) {
      console.warn("문의를 배정하지 못했습니다", error);
      setAssigning("failed");
    }
  }

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <InquiryBadge status={inquiry.status} />
        <span className="text-sm text-ink-2">{INQUIRY_CATEGORY_LABELS[inquiry.category]}</span>
        <h1 className="min-w-0 flex-1 basis-80 text-xl leading-8 font-extrabold text-ink">{inquiry.title}</h1>
        {inquiry.status !== "answered" && !mine && (
          <span className="flex items-center gap-3">
            {inquiry.assignee !== null && <span className="text-sm text-ink-2">담당 {inquiry.assignee.name}</span>}
            {assigning === "failed" && <span className="text-xs font-semibold text-danger">배정하지 못했어요</span>}
            <Button variant="secondary" disabled={assigning === "busy"} onClick={() => void assign()}>
              {assigning === "busy" ? "배정하는 중" : "나에게 배정"}
            </Button>
          </span>
        )}
        {inquiry.status !== "answered" && mine && <span className="text-sm font-semibold text-ink-2">내가 맡은 문의</span>}
      </div>

      <div className="mt-4 grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_28rem] md:gap-6">
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-label="문의 내용" className="rounded-md border border-line bg-ground p-4 md:p-6">
            <p className="text-sm text-ink-3">
              <b className="font-bold text-ink">{customer.name}</b> 고객 · {formatShortTime(inquiry.createdAt)}
              {order !== null && ` · 주문 ${order.orderNumber}`}
            </p>
            <p className="mt-2 text-base leading-6.5 whitespace-pre-line text-ink">{inquiry.body}</p>
            <InquiryPhotos photos={inquiry.photos} cell="size-30" className="mt-3" />
          </section>
          {sent !== undefined && <SendNotice repeated={sent.repeated} />}
          {inquiry.answer === null ? <AnswerForm detail={detail} templates={templates} onSent={setSent} /> : <SentAnswer answer={inquiry.answer} templates={templates} />}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Card title="고객" icon="person" aside={<span className="text-xs-plus text-ink-3">상담원 · 관리자에게만 보여요</span>}>
            <Rows
              rows={[
                ["이름", customer.name],
                ["전화", customer.phone ?? "번호 없음"],
                ["주소", customer.address ?? "주소 없음"],
                ["가입", `${formatDate(customer.joinedAt)} · 주문 ${String(customer.orderCount)}회 · 문의 ${String(customer.inquiryCount)}회`],
              ]}
            />
          </Card>
          {order !== null && <OrderCard order={order} link={user?.role === "admin" ? { to: `/admin/orders/${String(order.id)}`, label: "주문 상세" } : null} />}
          {order !== null && <PaymentCard payments={detail.payments} link={DEV_CONSOLE ? { to: `/_partners?q=${encodeURIComponent(order.orderNumber)}`, label: "거래 기록" } : null} />}
          {order !== null && <ParcelCard parcels={detail.parcels} link={DEV_CONSOLE && detail.parcels.length > 0 ? { to: `/_partners/parcels?q=${encodeURIComponent(order.orderNumber)}`, label: "배송 추적" } : null} />}
          <MessagesCard messages={detail.messages} hasPhone={customer.phone !== null} />
          <RecentOrdersCard detail={detail} />
        </div>
      </div>
    </>
  );
}

// ---- 답변 쓰기 ----

type SendState = { status: "idle" | "saving" | "sending" | "saved" } | { status: "failed"; error: ApiError };

/** 템플릿 자리를 이 문의의 고객 · 주문 값으로 채운다. 값이 없는 자리는 그대로 남아 상담원이 고친다. */
function templateValues(detail: InquiryDetailResponse) {
  const parcel = detail.parcels[0];
  return {
    고객명: detail.customer.name,
    주문번호: detail.order?.orderNumber,
    상품명: detail.order?.items[0]?.productName,
    송장번호: parcel?.trackingNo,
    택배사: parcel?.courierName,
  };
}

function AnswerForm({
  detail,
  templates,
  onSent,
}: {
  detail: InquiryDetailResponse;
  templates: ReplyTemplate[];
  onSent: (result: { repeated: boolean }) => void;
}) {
  const { inquiry } = detail;
  const revalidator = useRevalidator();
  const [body, setBody] = useState(inquiry.draftAnswer ?? "");
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [state, setState] = useState<SendState>({ status: "idle" });
  const busy = state.status === "saving" || state.status === "sending";

  function pick(id: number | null) {
    setTemplateId(id);
    const template = templates.find((item) => item.id === id);
    if (template !== undefined) setBody(fillTemplate(template.body, templateValues(detail)));
  }

  async function saveDraft() {
    setState({ status: "saving" });
    try {
      await callApi("saveInquiryDraft", { params: { inquiryId: inquiry.id }, body: { body } });
      setState({ status: "saved" });
      await revalidator.revalidate();
    } catch (error) {
      if (!isApiError(error)) throw error;
      setState({ status: "failed", error });
    }
  }

  async function send() {
    setState({ status: "sending" });
    try {
      const result = await callApi("answerInquiry", { params: { inquiryId: inquiry.id }, body: { body, templateId } });
      onSent({ repeated: result.repeated });
      setState({ status: "idle" });
      await revalidator.revalidate();
    } catch (error) {
      if (!isApiError(error)) throw error;
      setState({ status: "failed", error });
    }
  }

  return (
    <section aria-labelledby="answer-title" className="rounded-md border border-line bg-ground">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2 id="answer-title" className="text-sm font-extrabold text-ink">
          답변 쓰기
        </h2>
        <label htmlFor="answer-template" className="sr-only">
          답변 템플릿
        </label>
        <select
          id="answer-template"
          value={templateId ?? ""}
          onChange={(event) => {
            pick(event.target.value === "" ? null : Number(event.target.value));
          }}
          className="h-9 max-w-full rounded-md border border-line bg-ground px-3 text-sm font-semibold text-ink"
        >
          <option value="">템플릿 고르기</option>
          {InquiryCategorySchema.options.map((category) => {
            const group = templates.filter((template) => template.category === category);
            return group.length === 0 ? null : (
              <optgroup key={category} label={INQUIRY_CATEGORY_LABELS[category]}>
                {group.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.title}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </div>
      <div className="p-4">
        <label htmlFor="answer-body" className="sr-only">
          답변
        </label>
        <textarea
          id="answer-body"
          value={body}
          rows={8}
          maxLength={ANSWER_BODY_MAX}
          onChange={(event) => {
            setBody(event.target.value);
            if (state.status === "saved") setState({ status: "idle" });
          }}
          placeholder="고객에게 보낼 답변을 적어 주세요"
          className="w-full rounded-md border border-ink-3 bg-ground px-4 py-3 text-base leading-6.5 text-ink placeholder:text-ink-3"
        />
        {state.status === "failed" && (
          <p role="alert" className="mt-2 rounded-sm bg-danger-soft px-3 py-2 text-xs-plus font-semibold text-danger">
            {state.error.fieldErrors?.body?.[0] ?? state.error.message}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-xs-plus text-ink-3">
            {state.status === "saved" ? "답변 중으로 두었어요. 쓰던 답변이 저장됐어요" : "보내면 고객에게 알림톡이 가요"}
          </p>
          <div className="flex gap-2 max-md:w-full">
            <Button variant="secondary" disabled={busy} onClick={() => void saveDraft()} className="max-md:flex-1">
              {state.status === "saving" ? "저장하는 중" : "답변 중으로 두기"}
            </Button>
            <Button disabled={busy || body.trim() === ""} onClick={() => void send()} className="max-md:flex-1">
              {state.status === "sending" ? "보내는 중" : "답변 보내기"}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

/** 답변을 보냈다는 안내. 같은 답변이 이미 나가 있었으면(앞 요청의 응답만 못 받은 경우 등) 알림을 다시 보내지 않았다고 알린다. */
function SendNotice({ repeated }: { repeated: boolean }) {
  return (
    <p role="status" className="rounded-sm bg-status-delivered-bg px-3 py-2 text-xs-plus font-semibold text-status-delivered-text">
      {repeated ? "같은 답변이 이미 나가 있어요. 알림톡은 다시 보내지 않았어요" : "답변을 보냈어요"}
    </p>
  );
}

type AnswerNotification = NonNullable<InquiryDetailResponse["inquiry"]["answer"]>["notification"];

/** 답변이 고객에게 보낸 알림톡의 실제 결과(발신함의 그 건). 실패하면 고객이 알림을 못 받았다는 것을 상담원이 바로 안다. */
function NotificationLine({ notification }: { notification: AnswerNotification }) {
  if (notification === null) return <p className="mt-3 text-xs-plus text-ink-3">고객 번호가 없어 알림톡은 보내지 않았어요</p>;
  if (notification.result === "failed") {
    return (
      <p className="mt-3 text-xs-plus font-semibold text-danger">
        알림톡 실패 · {notification.failureReason ?? "이유 없음"} · {formatShortTime(notification.sentAt)}. 고객은 내 문의에서 답변을 볼 수 있어요
      </p>
    );
  }
  return <p className="mt-3 text-xs-plus text-ink-3 tabular-nums">고객에게 알림톡 보냄 · {formatShortTime(notification.sentAt)}</p>;
}

function SentAnswer({ answer, templates }: { answer: NonNullable<InquiryDetailResponse["inquiry"]["answer"]>; templates: ReplyTemplate[] }) {
  const template = templates.find((item) => item.id === answer.templateId);
  return (
    <section aria-label="보낸 답변" className="rounded-md border border-line bg-ground p-4 md:p-6">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-sm bg-accent px-1.5 py-0.5 text-xs font-bold text-ink">상담원</span>
        <b className="font-bold text-ink">{answer.agentName}</b>
        <span className="text-ink-3 tabular-nums">{formatShortTime(answer.answeredAt)}</span>
        {template !== undefined && <span className="text-ink-3">· 템플릿 {template.title}</span>}
      </p>
      <p className="mt-2 text-base leading-6.5 whitespace-pre-line text-ink">{answer.body}</p>
      <NotificationLine notification={answer.notification} />
    </section>
  );
}

// ---- 오른쪽 카드 ----

/** 바깥 시스템 콘솔(/_partners)은 개발 모드에서만 있다(router.tsx와 같은 조건). 없으면 그 링크를 숨긴다. */
const DEV_CONSOLE = import.meta.env.DEV;

/** 카드 아래 다른 화면으로 가는 링크. 그 화면을 열 권한이 없으면 null로 넘겨 숨긴다. */
type CardLink = { to: string; label: string } | null;

function Card({ title, icon, aside, link = null, children }: { title: string; icon: IconName; aside?: ReactNode; link?: CardLink; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-md border border-line bg-ground">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
          <Icon name={icon} className="size-4.5 text-ink-2" />
          {title}
        </h2>
        {aside}
      </div>
      <div className="px-4 py-3">
        {children}
        {link !== null && (
          <Link to={link.to} className="mt-2 flex items-center justify-end gap-0.5 text-xs-plus font-bold text-ink-2 underline-offset-2 hover:underline">
            {link.label}
            <Icon name="chevronRight" className="size-4" />
          </Link>
        )}
      </div>
    </section>
  );
}

function Rows({ rows, mono = [] }: { rows: [string, ReactNode][]; mono?: string[] }) {
  return (
    <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-y-1.5 text-sm leading-6">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-3">{label}</dt>
          <dd className={`text-ink ${mono.includes(label) ? "font-mono text-xs-plus leading-6" : ""}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OrderCard({ order, link }: { order: NonNullable<InquiryDetailResponse["order"]>; link: CardLink }) {
  const money: [string, number, boolean][] = [
    ["배송비", order.shippingFee, false],
    ["쿠폰", -order.couponDiscount, order.couponDiscount === 0],
    ["포인트", -order.pointUsed, order.pointUsed === 0],
  ];
  return (
    <Card
      title={`주문 ${order.orderNumber}`}
      icon="receipt"
      link={link}
      aside={
        <span className="flex items-center gap-2">
          <StatusBadge status={order.status} />
          <span className="text-xs-plus text-ink-3 tabular-nums">{formatShortTime(order.createdAt)}</span>
        </span>
      }
    >
      <ul className="flex flex-col gap-1.5 text-sm leading-6">
        {order.items.map((item, index) => (
          <li key={index} className="flex justify-between gap-3">
            <span className="text-ink-2">{item.productName}</span>
            <span className="shrink-0 text-ink tabular-nums">
              {item.quantity}개 · {krw(item.lineTotal)}
            </span>
          </li>
        ))}
        {money
          .filter(([, , hidden]) => !hidden)
          .map(([label, value]) => (
            <li key={label} className="flex justify-between gap-3">
              <span className="text-ink-2">{label}</span>
              <span className="text-ink tabular-nums">{value < 0 ? `−${krw(-value)}` : krw(value)}</span>
            </li>
          ))}
        <li className="flex justify-between gap-3 font-extrabold text-ink">
          <span>결제</span>
          <span className="tabular-nums">{krw(order.paidAmount)}</span>
        </li>
        {order.refundedAmount > 0 && (
          <li className="flex justify-between gap-3 text-danger">
            <span>환불</span>
            <span className="tabular-nums">−{krw(order.refundedAmount)}</span>
          </li>
        )}
      </ul>
    </Card>
  );
}

const PAYMENT_STATUS_TEXT = { approved: "승인", partially_cancelled: "부분 취소", cancelled: "취소" } as const;

function PaymentCard({ payments, link }: { payments: InquiryDetailResponse["payments"]; link: CardLink }) {
  return (
    <Card title="결제사 거래" icon="creditCard" link={link}>
      {payments.length === 0 ? (
        <p className="text-sm text-ink-3">결제사 거래가 없어요(포인트 · 쿠폰으로만 낸 주문)</p>
      ) : (
        <div className="flex flex-col gap-3 divide-line">
          {payments.map((payment) => (
            <Rows
              key={payment.id}
              mono={["거래 번호"]}
              rows={[
                ["거래 번호", payment.id],
                [
                  "상태",
                  <span key="status" className={payment.status === "approved" ? "" : "text-danger"}>
                    {PAYMENT_STATUS_TEXT[payment.status]} · {krw(payment.amount)} · {payment.cardLabel}
                    {payment.cancelledAmount > 0 && ` · 취소 ${krw(payment.cancelledAmount)}`}
                  </span>,
                ],
                ["승인 시각", `${formatShortTime(payment.approvedAt)} · 웹훅 ${String(payment.webhookCount)}회 받음`],
              ]}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

function ParcelCard({ parcels, link }: { parcels: InquiryDetailResponse["parcels"]; link: CardLink }) {
  return (
    <Card title="송장" icon="localShipping" link={link}>
      {parcels.length === 0 ? (
        <p className="text-sm text-ink-3">아직 등록된 송장이 없어요</p>
      ) : (
        <div className="flex flex-col gap-3">
          {parcels.map((parcel) => (
            <Rows
              key={parcel.trackingNo}
              mono={["송장 번호"]}
              rows={[
                ["택배사", parcel.courierName],
                ["송장 번호", parcel.trackingNo],
                ["상태", parcel.lastEvent === null ? "접수 전" : `${parcel.delivered ? "배송 완료" : parcel.lastEvent.title} · ${formatShortTime(parcel.lastEvent.at)}`],
              ]}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

const CHANNEL_TEXT: Record<SupportMessage["channel"], string> = { alimtalk: "알림톡", sms: "문자" };

function MessagesCard({ messages, hasPhone }: { messages: SupportMessage[]; hasPhone: boolean }) {
  return (
    <Card title={`보낸 알림 ${String(messages.length)}`} icon="bell" aside={<span className="text-xs-plus text-ink-3">이 고객 번호로 보낸 최근 알림</span>}>
      {messages.length === 0 ? (
        <p className="text-sm text-ink-3">{hasPhone ? "이 번호로 보낸 알림이 없어요" : "고객 번호가 없어 알림을 보내지 않아요"}</p>
      ) : (
        <ul className="-my-1 divide-y divide-line">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
              <span className="text-ink-3 tabular-nums">{formatShortTime(message.createdAt)}</span>
              <span className="text-ink">
                {CHANNEL_TEXT[message.channel]} · {message.template}
              </span>
              {message.result === "failed" && <span className="rounded-sm bg-danger-soft px-1.5 text-xs font-bold text-danger">실패 · {message.failureReason}</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecentOrdersCard({ detail }: { detail: InquiryDetailResponse }) {
  const others = detail.recentOrders.filter((row) => row.id !== detail.order?.id);
  return (
    <Card title={detail.order === null ? "이 고객의 최근 주문" : "다른 최근 주문"} icon="cart">
      {others.length === 0 ? (
        <p className="text-sm text-ink-3">{detail.order === null ? "주문이 없는 고객이에요" : "다른 주문이 없어요"}</p>
      ) : (
        <ul className="-my-1 divide-y divide-line">
          {others.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="font-semibold text-ink tabular-nums">{row.orderNumber}</span>
              <StatusBadge status={row.status} />
              <span className="min-w-0 flex-1 truncate text-ink-2 max-md:order-last max-md:basis-full">{summarize(row)}</span>
              <span className="text-ink tabular-nums">{krw(row.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
