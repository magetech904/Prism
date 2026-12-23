import {
  printValidationReport,
  validatePlanFile,
} from "../lib/plan-validate";
import {helpOrFail, reportFailure, requireProjectRoot} from "./helpers";

const HELP = `Prism validate — check a plan before spending time on a render

Usage:
  npm run validate -- <plan.json>

Example:
  npm run validate -- samples/test-plan.json

What it checks:
  • the JSON shape (missing fields, wrong types, unknown keys)
  • component names and every component setting (with plain-English fixes)
  • timings: negative times, zero-length events, events that run past the end
  • files: source video, words file, sticker images
  • words: out-of-order, overlapping or out-of-video word timings
  • overlaps: two effects on screen at once that would cover each other
  • source limits: start/end inside the actual video, output size and fps

Exit code 0 means "safe to render" (warnings may still be printed).
Exit code 1 means "there are errors; fix them first".
`;

const main = async (): Promise<void> => {
  const projectRoot = requireProjectRoot();
  const args = helpOrFail(process.argv.slice(2), HELP);
  if (!args) {
    return;
  }
  if (args.length === 0) {
    console.error(`✗ No plan file was given.\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  if (args.length > 1) {
    console.error(
      `✗ Expected one plan file, but received ${args.length}: ${args.join(
        ", ",
      )}.\n  Put the plan path in quotes if it contains spaces, and pass only one plan.\n\n${HELP}`,
    );
    process.exitCode = 1;
    return;
  }

  const result = await validatePlanFile(args[0], {projectRoot});
  printValidationReport(result);
  process.exitCode = result.ok ? 0 : 1;
};

main().catch((error: unknown) => {
  reportFailure(error, "validate");
  process.exitCode = 1;
});
