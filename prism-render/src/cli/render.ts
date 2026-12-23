import fs from "node:fs";
import path from "node:path";
import {renderMedia, selectComposition} from "@remotion/renderer";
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

const HELP = `Prism render — turn a checked plan into an MP4

Usage:
  npm run render -- <plan.json>

Example:
  npm run render -- samples/test-plan.json
  → writes out/test-plan.mp4

The plan is validated first. If there are errors, nothing is rendered and every
problem is printed in plain words. Warnings are printed but do not block a render.

Output:
  A 1080x1920, 30 fps H.264 MP4 with AAC audio in the out/ folder.
  The file is named after the plan file, so samples/test-plan.json becomes
  out/test-plan.mp4.

This is the slow, final step. Use "npm run frames" while iterating on a plan.
`;

const main = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  const args = helpOrFail(process.argv.slice(2), HELP);
  if (!args) {
    return;
  }
  if (args.length !== 1) {
    console.error(
      `✗ Expected exactly one plan file, but received ${args.length}.\n  Example: npm run render -- samples/test-plan.json\n\n${HELP}`,
    );
    process.exitCode = 1;
    return;
  }

  const check = await validatePlanFile(args[0], {projectRoot});
  printValidationReport(check);

  if (!check.ok || !check.plan || !check.source || check.durationInFrames === null) {
    console.error(
      "\nNothing was rendered because the plan has errors. Fix the errors above, then run render again.",
    );
    process.exitCode = 1;
    return;
  }

  const planName = path.basename(
    check.planPath,
    path.extname(check.planPath),
  ) || "video";
  const outDir = path.join(projectRoot, "out");
  fs.mkdirSync(outDir, {recursive: true});
  const outputPath = path.join(outDir, `${planName}.mp4`);
  const displayOut = path.relative(projectRoot, outputPath);
  const inputProps = inputPropsFor(check.plan, check.words ?? []);

  console.log(
    `\nRendering ${path.relative(projectRoot, check.planPath)} → ${displayOut}`,
  );
  console.log(
    `  ${check.plan.meta.size.width}x${check.plan.meta.size.height}, ${check.plan.meta.fps} fps, ${check.durationInFrames} frames (${check.durationSeconds?.toFixed(
      2,
    )}s)`,
  );

  let browser: Awaited<ReturnType<typeof openRemotionBrowser>> | null = null;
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

    let lastBucket = 0;
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      outputLocation: outputPath,
      inputProps,
      crf: 18,
      pixelFormat: "yuv420p",
      audioCodec: "aac",
      audioBitrate: "192k",
      overwrite: true,
      puppeteerInstance: browser,
      logLevel: "error",
      onProgress: ({progress}) => {
        const bucket = Math.min(10, Math.floor(progress * 10));
        if (bucket > lastBucket) {
          lastBucket = bucket;
          console.log(`  Rendering… ${Math.round(progress * 100)}%`);
        }
      },
    });
  } catch (error) {
    reportFailure(error, "render");
    process.exitCode = 1;
    return;
  } finally {
    await closeBrowserQuietly(browser);
  }

  if (!fs.existsSync(outputPath)) {
    console.error(
      `\n✗ The renderer reported success, but ${displayOut} does not exist. Check the out/ folder, free disk space, and try again.`,
    );
    process.exitCode = 1;
    return;
  }

  const bytes = fs.statSync(outputPath).size;
  console.log(
    `\n✓ Done. Wrote ${displayOut} (${formatMegabytes(bytes)}, ${
      check.durationInFrames
    } frames, ${check.durationSeconds?.toFixed(2)}s).`,
  );
  console.log(
    `  To make stills for review: npm run frames -- ${path.relative(
      projectRoot,
      check.planPath,
    )} 0.8,2.6,4.33,12.0,19.67,24.8`,
  );
};

main().catch((error: unknown) => {
  reportFailure(error, "render");
  process.exitCode = 1;
});
