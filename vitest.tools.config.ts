import { defineConfig } from "vitest/config";

// 강의용 도구(실습 준비 · 세션 뷰어 · 하네스 점검)의 테스트. 실습에서는 돌릴 일이 없다.
// 강의 레포에서 tools/를 고쳤을 때 올리기 전에 npm run test:tools로 돌린다.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tools/*/src/**/*.test.ts", "tools/workshop/skills/**/*.test.mjs"],
    // 자식 프로세스와 임시 git 레포를 많이 쓴다. Windows에서는 이슈 36개를 올리는 테스트 하나가 25초 넘게 걸리고, 전체를 함께 돌리면 더 걸린다.
    testTimeout: 120_000,
  },
});
