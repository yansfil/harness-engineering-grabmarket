import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// 화면이 그려지기를 기다리는 시간. 기본 1초는 느린 PC에서 첫 화면을 불러오다 넘긴다. 나타나면 바로 넘어가므로 빠른 PC에서는 그대로다.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
});
