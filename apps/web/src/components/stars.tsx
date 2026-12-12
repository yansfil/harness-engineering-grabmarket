import { useRef } from "react";

const STAR_PATH = "M10 1.6l2.5 5.2 5.7.8-4.1 4 1 5.7L10 14.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z";
const SCORES = [1, 2, 3, 4, 5] as const;

export const RATING_WORDS: Record<number, string> = { 1: "별로예요", 2: "아쉬워요", 3: "보통이에요", 4: "좋아요", 5: "아주 좋아요" };

/** 별점 5개(채운 별은 잉크, 빈 별은 구분선색). */
export function Stars({ score, size = "s" }: { score: number; size?: "s" | "m" }) {
  const box = size === "m" ? "size-5" : "size-4";
  return (
    <span role="img" aria-label={`5점 만점에 ${score}점`} className="inline-flex items-center gap-px">
      {SCORES.map((n) => (
        <svg key={n} viewBox="0 0 20 20" aria-hidden="true" className={`${box} ${n <= score ? "fill-ink" : "fill-line"}`}>
          <path d={STAR_PATH} />
        </svg>
      ))}
    </span>
  );
}

/** 별점 고르기. 별을 누르거나 방향키로 바꾼다(라디오 묶음). */
export function StarInput({ value, onChange }: { value: number; onChange: (score: number) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(event: React.KeyboardEvent, current: number) {
    const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = Math.min(5, Math.max(1, current + step));
    onChange(next);
    refs.current[next - 1]?.focus();
  }

  return (
    <div role="radiogroup" aria-label="별점" className="flex items-center gap-1">
      {SCORES.map((n) => (
        <button
          key={n}
          ref={(node) => {
            refs.current[n - 1] = node;
          }}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n}점 ${RATING_WORDS[n] ?? ""}`}
          tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
          onClick={() => {
            onChange(n);
          }}
          onKeyDown={(event) => {
            move(event, value === 0 ? n : value);
          }}
          className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          <svg viewBox="0 0 20 20" aria-hidden="true" className={`size-9 ${n <= value ? "fill-ink" : "fill-line"}`}>
            <path d={STAR_PATH} />
          </svg>
        </button>
      ))}
    </div>
  );
}
