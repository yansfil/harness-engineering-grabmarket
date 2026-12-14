// 강사용 npm run checkpoint -- part2: 내 레포(강의 레포에서 Use this template으로 만든 녹화용 레포)의
// 지금 커밋을 강의 레포의 태그 part2로, 지금 GitHub 이슈를 그 릴리스의 issues.json으로 올린다.
// 수강생은 npm run setup -- part2로 이 상태에 맞춘다. 다시 올리면 태그와 이슈 목록을 새것으로 바꾼다.
import { CHECKPOINT_NAME, makeCheckpoint } from "./checkpoint.ts";
import { GhClient } from "./github.ts";
import { REPO_ROOT } from "./paths.ts";
import { runSteps, StepFailure, type Step } from "./report.ts";

const SCRIPT = "checkpoint.mjs";
export const TOTAL_STEPS = 3;

/** scripts/checkpoint.mjs가 Node를 확인한 뒤 부른다. 종료 코드를 돌려준다. */
export async function runCheckpoint(argv: readonly string[]): Promise<number> {
  const [tag] = argv;
  if (argv.length !== 1 || tag === undefined || !CHECKPOINT_NAME.test(tag)) {
    console.error(`${SCRIPT}: 쓰는 법: npm run checkpoint -- part2`);
    return 1;
  }
  const found: { gh: GhClient | null; course: string; courseUrl: string } = { gh: null, course: "", courseUrl: "" };
  const steps: Step[] = [
    {
      name: "GitHub 확인",
      run: () => {
        const gh = GhClient.connect(REPO_ROOT);
        const repo = gh.repo();
        if (repo.template === null) throw new StepFailure(`${repo.fullName}는 강의 레포에서 Use this template으로 만든 레포가 아닙니다.`, ["녹화용 레포에서 실행하세요."]);
        Object.assign(found, { gh, course: repo.template.fullName, courseUrl: repo.template.cloneUrl });
        return `${repo.fullName} → 강의 레포 ${repo.template.fullName}`;
      },
    },
    {
      name: `${tag} 올리기`,
      run: () => {
        if (found.gh === null) throw new Error("GitHub 확인 단계가 먼저 돌아야 합니다");
        return makeCheckpoint({ repo: REPO_ROOT, courseRepo: found.course, courseUrl: found.courseUrl, tag, tracker: found.gh, store: found.gh });
      },
    },
  ];
  if (!(await runSteps(SCRIPT, steps, 2, TOTAL_STEPS))) return 1;
  console.log(`\n수강생은 npm run setup -- ${tag}로 이 상태에 맞춥니다.`);
  return 0;
}
