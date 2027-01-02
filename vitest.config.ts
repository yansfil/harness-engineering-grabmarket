import { defineConfig } from "vitest/config";

// 그랩마켓(쇼핑몰)의 테스트. npm test · npm run verify가 돌린다.
// 강의용 도구(tools/)의 테스트는 vitest.tools.config.ts에 있고 npm run test:tools로 따로 돌린다.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["packages/*/src/**/*.test.ts", "apps/api/src/**/*.test.ts", "tests/**/*.test.ts"],
          // npm run ci 테스트는 임시 git 레포와 자식 프로세스를 쓴다. Windows는 프로세스를 띄우는 일이 느려 넉넉히 둔다.
          testTimeout: 120_000,
        },
      },
      "apps/web",
    ],
  },
});
