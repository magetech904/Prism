import path from "node:path";
import {bundle} from "@remotion/bundler";
import {
  ensureBrowser,
  openBrowser,
  type HeadlessBrowser,
} from "@remotion/renderer";
import type {Plan} from "../lib/plan-schema";
import type {Word} from "../lib/words-context";
import {findProjectRoot} from "../lib/project";

/**
 * Shared plumbing for the three command-line tools. Nothing here is imported by
 * the browser bundle; it only runs in Node when you type `npm run ...`.
 */

export class StageError extends Error {
  readonly stage: string;
  readonly hint: string;
  readonly causeDetail: string | null;

  constructor(params: {
    stage: string;
    message: string;
    hint: string;
    cause?: unknown;
  }) {
    super(params.message);
    this.name = "PrismStageError";
    this.stage = params.stage;
    this.hint = params.hint;
    this.causeDetail =
      params.cause === undefined
        ? null
        : params.cause instanceof Error
          ? params.cause.message
          : String(params.cause);
  }
}

export const requireProjectRoot = (): string => {
  const root = findProjectRoot();
  if (!root) {
    console.error(
      "✗ This command must be run from inside the prism-render project folder (the folder containing package.json with name \"prism-render\").\n  Run: cd prism-render\n  Then try again.",
    );
    process.exit(1);
  }
  return root;
};

export const helpOrFail = (
  args: string[],
  helpText: string,
): string[] | null => {
  if (args.includes("--help") || args.includes("-h")) {
    console.log(helpText);
    return null;
  }
  const unknownFlag = args.find((arg) => arg.startsWith("-"));
  if (unknownFlag) {
    console.error(
      `✗ Unknown option "${unknownFlag}".\n\n${helpText}`,
    );
    process.exitCode = 1;
    return null;
  }
  return args;
};

/**
 * Bundle the Remotion project once. This is the step that catches TypeScript /
 * JSX / import errors, so its hint points at the typecheck.
 */
export const bundleProject = async (projectRoot: string): Promise<string> => {
  const entryPoint = path.resolve(projectRoot, "src", "index.ts");
  try {
    return await bundle({
      entryPoint,
      publicDir: path.resolve(projectRoot, "public"),
      rootDir: projectRoot,
    });
  } catch (cause) {
    throw new StageError({
      stage: "build",
      message: "The project could not be built, so there is nothing to render.",
      hint: "Run `npm run typecheck` to see the source error, fix it, then try again. If the error mentions a missing module, run `npm install` first.",
      cause,
    });
  }
};

/** Make sure Remotion's headless Chrome is present before opening it. */
export const ensureBrowserReady = async (): Promise<void> => {
  try {
    await ensureBrowser({logLevel: "error"});
  } catch (cause) {
    throw new StageError({
      stage: "browser",
      message:
        "Remotion needs its headless Chrome browser, but it is missing or could not be prepared.",
      hint: "Run `npx remotion browser ensure` in the prism-render folder, then try again. If you are offline, connect to the internet once so it can download.",
      cause,
    });
  }
};

export const openRemotionBrowser = async (): Promise<HeadlessBrowser> => {
  try {
    return await openBrowser("chrome", {logLevel: "error"});
  } catch (cause) {
    throw new StageError({
      stage: "browser",
      message: "Remotion could not open its headless Chrome browser.",
      hint: "Run `npx remotion browser ensure`, then try again. Close other heavy apps if memory is low.",
      cause,
    });
  }
};

export const closeBrowserQuietly = async (
  browser: HeadlessBrowser | null,
): Promise<void> => {
  try {
    await browser?.close({silent: true});
  } catch {
    // A failed close must never hide the real error the command is reporting.
  }
};

/** The props passed into the PrismPlan composition. */
export const inputPropsFor = (
  plan: Plan,
  words: Word[],
): Record<string, unknown> => ({
  plan,
  words,
});

/** Print a StageError or any unexpected error in plain words, never silently. */
export const reportFailure = (error: unknown, context: string): void => {
  console.error(`\n✗ ${context} failed.`);
  if (error instanceof StageError) {
    console.error(`\nWhat went wrong:\n  ${error.message}`);
    if (error.causeDetail) {
      const detail = error.causeDetail.trim();
      const shown = detail.length > 4000 ? `${detail.slice(0, 4000)}\n  … (details shortened)` : detail;
      console.error(`  Details:\n${shown
        .split("\n")
        .map((line) => `    ${line}`)
        .join("\n")}`);
    }
    console.error(`\nHow to fix it:\n  ${error.hint}`);
  } else {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nWhat went wrong:\n  ${message}`);
    console.error(
      "\nHow to fix it:\n  This was not an expected failure. Run `npm run typecheck` to check the project, make sure `npm install` finished, and try again. Set PRISM_DEBUG=1 to print the full stack trace.",
    );
    if (process.env.PRISM_DEBUG && error instanceof Error && error.stack) {
      console.error(`\n${error.stack}`);
    }
  }
};

export const formatMegabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toFixed(1)} MB`;
