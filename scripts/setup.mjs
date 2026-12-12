// 실습 준비: npm run setup [-- part2]
// Node 확인 → claude 명령 → 의존성 → DB → .env → GitHub 이슈. claude는 띄우지 않는다.
// 파트 이름을 붙이면 그 파트를 시작하는 상태로 맞춘다(tools/setup/src/setup.ts).
// 이 파일은 지원하지 않는 Node에서도 돌아 "Node 확인" 실패를 보여야 하므로, Node를 확인한 뒤에만 TypeScript 모듈을 불러온다.
import { checkNode } from "../tools/setup/node-check.mjs";

const args = process.argv.slice(2);
// 단계 수: setup.ts의 TOTAL_STEPS(6) · RESET_TOTAL_STEPS(9)와 같다.
if (!checkNode("setup.mjs", args.length === 0 ? 6 : 9)) process.exit(1);

import("../tools/setup/src/setup.ts")
  .then((setup) => setup.runSetup(args))
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error("setup.mjs: 예상하지 못한 오류로 멈췄습니다.", error);
    process.exit(1);
  });
