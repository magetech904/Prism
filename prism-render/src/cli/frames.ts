import fs from "node:fs";
import path from "node:path";
import {renderStill, selectComposition} from "@remotion/renderer";
import {
  printValidationReport,
  validatePlanFile,
} from "../lib/plan-validate";
import {
  StageError,
  bundleProject,
  closeBrowserQuietly,
  ensureBrowserReady,
  formatMegabytes,
  helpOrFail,
  inputPropsFor,
  openRemotionBrowser,
  reportFailure,
  requireProjectRoot,
} from "./helpers";

const HELP = `Prism frames — render still pictures from a plan for review

Usage:
  npm run frames -- <plan.json> <seconds> [seconds...]

Seconds may be separated by commas and/or spaces. Each time must be from 0 up
to (but not including) the end of the video. The plan's fps decides the exact
frame: time × fps, rounded to the nearest frame.

Examples:
  npm run frames -- samples/test-plan.json 0.8,2.6,4.4,7.0,18.7,22.5
  npm run frames -- samples/test-plan.json 0.8 2.6 4.4 7.0

Output:
  PNG stills, 1080x1920, in out/frames/
  Named like: out/frames/test-plan-01-0.80s.png, test-plan-02-2.60s.png, …
  The plan number in the name is the order of the seconds you passed in.
  PNG is used (not JPEG) so small type stays crisp enough for an AI critic or
  a person zooming in on a phone.

The plan is validated first. Errors stop the command before any frame is drawn.
`;

const main = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  const args = helpOrFail(process.argv.slice(2), HELP);
  if (!args) {
    return;
  }
  if (args.length === 0) {
    console.error(
      `✗ No plan file was given.\n  Example: npm run frames -- samples/test-plan.json 0.8,2.6,4.4\n\n${HELP}`,
    );
    process.exitCode = 1;
    return;
  }

  const planArg = args[0];
  const timeTokens = args
    .slice(1)
    .join(",")
    .split(/[,\s]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  if (timeTokens.length === 0) {
    console.error(
      `✗ No frame times were given.\n  Example: npm run frames -- ${planArg} 0.8,2.6,4.4,7.0,18.7,22.5\n\n${HELP}`,
    );
    process.exitCode = 1;
    return;
  }

  const check = await validatePlanFile(planArg, {projectRoot});
  printValidationReport(check);

  if (!check.ok || !check.plan || !check.source || check.durationInFrames === null) {
    console.error(
      "\nNo frames were rendered because the plan has errors. Fix the errors above, then run frames again.",
    );
    process.exitCode = 1;
    return;
  }

  const fps = check.plan.meta.fps;
  const totalFrames = check.durationInFrames;
  const maxTime = (totalFrames - 1) / fps;
  const requests: Array<{time: number; frame: number}> = [];
  const badTokens: string[] = [];
  for (const token of timeTokens) {
    const seconds = Number(token);
    if (!Number.isFinite(seconds)) {
      badTokens.push(`"${token}" is not a number`);
      continue;
    }
    if (seconds < 0) {
      badTokens.push(`"${token}" is negative`);
      continue;
    }
    const frame = Math.round(seconds * fps);
    if (frame < 0 || frame >= totalFrames) {
      badTokens.push(
        `"${token}" is at or after the end of the video (${check.durationSeconds?.toFixed(
          2,
        )}s); the last frame starts at ${maxTime.toFixed(2)}s`,
      );
      continue;
    }
    requests.push({time: seconds, frame});
  }
  if (badTokens.length > 0) {
    console.error(
      `\n✗ Some frame times cannot be used:\n${badTokens
        .map((text) => `  • ${text}`)
        .join("\n")}\n  Pass times between 0 and ${maxTime.toFixed(
        2,
      )} seconds, for example: npm run frames -- ${planArg} 0.8,2.6,4.4`,
    );
    process.exitCode = 1;
    return;
  }

  const planName = path.basename(
    check.planPath,
    path.extname(check.planPath),
  ) || "video";
  const outDir = path.join(projectRoot, "out", "frames");
  fs.mkdirSync(outDir, {recursive: true});
  const inputProps = inputPropsFor(check.plan, check.words ?? []);

  console.log(
    `\nRendering ${requests.length} still${requests.length === 1 ? "" : "s"} from ${path.relative(
      projectRoot,
      check.planPath,
    )} into out/frames/`,
  );

  let browser: Awaited<ReturnType<typeof openRemotionBrowser>> | null = null;
  const written: string[] = [];
  try {
    const serveUrl = await bundleProject(projectRoot);
    console.log("  Built the project. Preparing the browser…");
    await ensureBrowserReady();
    browser = await openRemotionBrowser();

    let composition;
    try {
      composition = await selectComposition({
        serveUrl,
        id: "PrismPlan",
        inputProps,
        puppeteerInstance: browser,
        logLevel: "error",
      });
    } catch (cause) {
      throw new StageError({
        stage: "composition",
        message:
          "Remotion could not load the PrismPlan composition from the project.",
        hint: "Check that PrismPlan is registered in src/Root.tsx and that the sample plan / imported JSON files are intact. Run `npm run typecheck`.",
        cause,
      });
    }

    for (let index = 0; index < requests.length; index++) {
      const {time, frame} = requests[index];
      const fileName = `${planName}-${String(index + 1).padStart(
        2,
        "0",
      )}-${time.toFixed(2)}s.png`;
      const outputLocation = path.join(outDir, fileName);
      try {
        await renderStill({
          composition,
          serveUrl,
          output: outputLocation,
          frame,
          imageFormat: "png",
          inputProps,
          puppeteerInstance: browser,
          overwrite: true,
          logLevel: "error",
        });
      } catch (cause) {
        throw new StageError({
          stage: "still",
          message: `The still at ${time.toFixed(
            2,
          )}s (frame ${frame}) could not be rendered.`,
          hint: "Try that time again; if the same frame keeps failing, check that the media/asset paths exist in public/ and run `npm run validate` again.",
          cause,
        });
      }
      written.push(outputLocation);
      console.log(
        `  [${index + 1}/${requests.length}] ${time.toFixed(2)}s (frame ${frame}) → ${path.relative(
          projectRoot,
          outputLocation,
        )}`,
      );
    }
  } catch (error) {
    reportFailure(error, "frames");
    process.exitCode = 1;
    return;
  } finally {
    await closeBrowserQuietly(browser);
  }

  const totalBytes = written.reduce((sum, file) => {
    try {
      return sum + fs.statSync(file).size;
    } catch {
      return sum;
    }
  }, 0);
  console.log(
    `\n✓ Done. Wrote ${written.length} still${written.length === 1 ? "" : "s"} (${formatMegabytes(
      totalBytes,
    )}) to out/frames/.`,
  );
  console.log("  Open the PNGs listed above to judge framing, type and contrast.");
};

main().catch((error: unknown) => {
  reportFailure(error, "frames");
  process.exitCode = 1;
});
