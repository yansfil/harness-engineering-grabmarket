// 세션 기록 파일 하나를 붙은 바이트만 이어서 읽는다. 본 대화 파일과 서브에이전트 파일이 함께 쓴다.
import { closeSync, openSync, readSync } from "node:fs";
import { TranscriptBuilder, type BuilderOptions, type SessionTranscript } from "./transcript.ts";

const NEWLINE = 0x0a;

export class TranscriptFile {
  readonly #path: string;
  readonly #options: BuilderOptions;
  #builder: TranscriptBuilder;
  #transcript: SessionTranscript;
  #size = -1;
  #mtimeMs = -1;
  #offset = 0;
  /** 줄바꿈으로 아직 닫히지 않은 마지막 조각. 다음에 읽은 바이트 앞에 붙인다. */
  #pending = Buffer.alloc(0);

  constructor(filePath: string, options: BuilderOptions) {
    this.#path = filePath;
    this.#options = options;
    this.#builder = new TranscriptBuilder(options);
    this.#transcript = this.#builder.build();
  }

  get transcript(): SessionTranscript {
    return this.#transcript;
  }

  /** 크기나 수정 시각이 바뀌었으면 새로 붙은 바이트만 읽는다. 파일이 줄었으면(다시 쓰였으면) 처음부터 읽는다. 바뀌었으면 true. */
  refresh(size: number, mtimeMs: number): boolean {
    if (size === this.#size && mtimeMs === this.#mtimeMs) return false;
    if (size < this.#offset) {
      this.#builder = new TranscriptBuilder(this.#options);
      this.#offset = 0;
      this.#pending = Buffer.alloc(0);
    }
    const fd = openSync(this.#path, "r");
    try {
      const fresh = Buffer.alloc(size - this.#offset);
      const read = readSync(fd, fresh, 0, fresh.length, this.#offset);
      this.#offset += read;
      const bytes = Buffer.concat([this.#pending, fresh.subarray(0, read)]);
      // 줄바꿈 바이트는 UTF-8 여러 바이트 글자 안에 나오지 않으므로 여기서 잘라도 글자가 깨지지 않는다.
      const lastNewline = bytes.lastIndexOf(NEWLINE);
      if (lastNewline !== -1) {
        for (const line of bytes.subarray(0, lastNewline).toString("utf8").split("\n")) this.#builder.addLine(line);
      }
      this.#pending = Buffer.from(bytes.subarray(lastNewline + 1));
    } finally {
      closeSync(fd);
    }
    this.#size = size;
    this.#mtimeMs = mtimeMs;
    this.#transcript = this.#builder.build();
    return true;
  }
}
