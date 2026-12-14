import { INQUIRY_CATEGORY_LABELS, InquiryCategorySchema, type ReplyTemplate, TEMPLATE_FIELDS } from "@grabmarket/contracts";
import { Fragment } from "react";
import { Link, useLoaderData, useSearchParams } from "react-router";
import { callApi } from "../api/client.ts";
import { Loaded } from "../components/loaded.tsx";
import { Bone, EmptyState } from "../components/states.tsx";
import { formatDate } from "../lib/format.ts";
import { streamed } from "../lib/streamed.ts";

export function supportTemplatesLoader() {
  return { result: streamed(callApi("listReplyTemplates")) };
}

/** 답변 템플릿(보기 전용). 문의 상세의 답변 쓰기에서 골라 쓴다. 추가 · 수정 화면은 없다. */
export function SupportTemplatesPage() {
  const { result } = useLoaderData<typeof supportTemplatesLoader>();
  return (
    <Loaded
      resolve={result}
      failure="답변 템플릿을 불러오지 못했어요"
      skeleton={
        <div aria-hidden="true" className="grid gap-4 md:grid-cols-[20rem_minmax(0,1fr)]">
          <Bone className="h-120 w-full" />
          <Bone className="h-80 w-full" />
        </div>
      }
    >
      {({ templates }) => <Templates templates={templates} />}
    </Loaded>
  );
}

function Templates({ templates }: { templates: ReplyTemplate[] }) {
  const [params] = useSearchParams();
  const selected = templates.find((template) => String(template.id) === params.get("id")) ?? templates[0];
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl leading-8 font-extrabold text-ink">답변 템플릿</h1>
        <span className="text-sm text-ink-2">{templates.length}개 · 보기 전용</span>
        <p className="w-full rounded-md border border-line bg-ground px-4 py-2.5 text-xs-plus text-ink-2 md:ml-auto md:w-auto">템플릿 추가 · 수정은 개발에 요청해 주세요</p>
      </div>
      {selected === undefined ? (
        <div className="mt-4 rounded-md border border-line bg-ground">
          <EmptyState title="아직 템플릿이 없어요" />
        </div>
      ) : (
        <div className="mt-4 grid items-start gap-4 md:grid-cols-[20rem_minmax(0,1fr)]">
          <nav aria-label="템플릿 목록" className="rounded-md border border-line bg-ground py-2">
            {InquiryCategorySchema.options.map((category) => {
              const group = templates.filter((template) => template.category === category);
              if (group.length === 0) return null;
              return (
                <Fragment key={category}>
                  <p className="px-4 pt-3 pb-1 text-xs font-bold text-ink-3">{INQUIRY_CATEGORY_LABELS[category]}</p>
                  <ul>
                    {group.map((template) => (
                      <li key={template.id}>
                        <Link
                          to={`/support/templates?id=${String(template.id)}`}
                          aria-current={template.id === selected.id ? "page" : undefined}
                          className={`flex h-11 items-center justify-between gap-3 border-l-3 px-4 text-sm ${
                            template.id === selected.id ? "border-accent bg-accent-soft font-extrabold text-ink" : "border-transparent font-semibold text-ink"
                          }`}
                        >
                          {template.title}
                          <span className="text-xs font-normal text-ink-3 tabular-nums">{template.usedLast30Days}회</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Fragment>
              );
            })}
          </nav>
          <TemplateView template={selected} />
        </div>
      )}
    </>
  );
}

/** 본문의 {고객명} 같은 자리를 칩으로 보여 준다. */
function TemplateBody({ body }: { body: string }) {
  const parts = body.split(/(\{[^{}]+\})/g);
  return (
    <p className="text-base leading-8 whitespace-pre-line text-ink">
      {parts.map((part, index) =>
        /^\{[^{}]+\}$/.test(part) ? (
          <span key={index} className="mx-0.5 rounded-sm bg-accent-soft px-1.5 py-0.5 font-mono text-sm">
            {part}
          </span>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </p>
  );
}

function TemplateView({ template }: { template: ReplyTemplate }) {
  return (
    <section aria-labelledby="template-title" className="rounded-md border border-line bg-ground p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="template-title" className="text-lg font-extrabold text-ink">
          {template.title}
        </h2>
        <span className="rounded-sm bg-canvas px-1.5 py-0.5 text-xs font-bold text-ink-2">{INQUIRY_CATEGORY_LABELS[template.category]}</span>
        <span className="text-xs-plus text-ink-3 md:ml-auto">
          최근 30일 {template.usedLast30Days}회 사용 · {formatDate(template.updatedAt)} 수정
        </span>
      </div>
      <h3 className="mt-5 text-sm font-bold text-ink">본문</h3>
      <div className="mt-2 rounded-md border border-line bg-canvas p-4">
        <TemplateBody body={template.body} />
      </div>
      <h3 className="mt-5 text-sm font-bold text-ink">쓸 수 있는 값</h3>
      <ul className="mt-2 flex flex-wrap gap-2">
        {TEMPLATE_FIELDS.map((field) => (
          <li key={field} className="rounded-sm bg-accent-soft px-1.5 py-0.5 font-mono text-sm text-ink">
            {`{${field}}`}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs-plus text-ink-3">문의 상세의 답변 쓰기에서 이 템플릿을 고르면 값이 그 문의의 고객 · 주문으로 채워져요.</p>
    </section>
  );
}
