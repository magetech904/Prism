/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import path from "node:path";
import {getVideoMetadata} from "@remotion/renderer";
import type {ComponentContract, Footprint, Rect} from "./contract";
import {FONT_NAMES, VIDEO_SPEC} from "./design-tokens";
import {planSchema, wordsFileSchema, type Plan} from "./plan-schema";
import {componentTypeList, registry} from "./registry";
import {
  isFile,
  normalizePublicRelative,
  publicDirectory,
  resolvePlanPath,
} from "./project";
import type {Word} from "./words-context";

/**
 * Plan validation
 * ---------------
 * Everything the AI editor writes is checked here before a single video frame
 * is rendered. The goal is not just "valid / invalid": each problem says what
 * is wrong, where it is, and what to change. We collect as many problems as we
 * can in one pass so the editor can fix them together instead of playing
 * whack-a-mole.
 *
 * Levels:
 *  - error: the render cannot be trusted, so the CLI refuses to render.
 *  - warning: the render can go ahead, but something may look wrong.
 */

export type ProblemLevel = "error" | "warning";

export type Problem = {
  level: ProblemLevel;
  code: string;
  /** A short location label, e.g. "Event 3 (hook_card)" or "meta.source". */
  where: string;
  /** Complete plain-English explanation, including how to fix it. */
  message: string;
};

export type SourceSummary = {
  relativePath: string;
  absolutePath: string;
  fps: number;
  durationSeconds: number;
  width: number;
  height: number;
};

export type PlanValidation = {
  /** True only when there are zero errors. Warnings do not block rendering. */
  ok: boolean;
  planPath: string;
  projectRoot: string;
  plan: Plan | null;
  words: Word[] | null;
  wordsPath: string | null;
  source: SourceSummary | null;
  durationSeconds: number | null;
  durationInFrames: number | null;
  problems: Problem[];
};

const sec = (value: number): string => `${value.toFixed(2)}s`;
const round2 = (value: number): number => Math.round(value * 100) / 100;

const error = (code: string, where: string, message: string): Problem => ({
  level: "error",
  code,
  where,
  message,
});

const warning = (code: string, where: string, message: string): Problem => ({
  level: "warning",
  code,
  where,
  message,
});

/* ------------------------------------------------------------------ */
/* Zod error -> plain English                                          */
/* ------------------------------------------------------------------ */

const UNWRAP_TYPES = new Set([
  "default",
  "optional",
  "nullable",
  "prefault",
  "readonly",
]);

/**
 * Look up the schema at a path (e.g. ["events", 0, "t"]) and collect the
 * nearest `.describe(...)` text along the way. Zod stores `.describe()` on the
 * wrapper, so this unwraps defaults/optional while remembering descriptions.
 */
const schemaInfoAtPath = (
  schema: any,
  segments: Array<string | number>,
): {schema: any; description: string | undefined} => {
  let current: any = schema;
  let description: string | undefined;

  const unwrap = (): void => {
    let guard = 0;
    while (current?.def && UNWRAP_TYPES.has(current.def.type) && guard++ < 20) {
      if (!description && typeof current.description === "string") {
        description = current.description;
      }
      current = current.def.innerType;
    }
    if (!description && typeof current?.description === "string") {
      description = current.description;
    }
  };

  unwrap();
  for (const segment of segments) {
    const def = current?.def;
    if (!def) {
      return {schema: null, description};
    }
    if (def.type === "object" || current?.shape) {
      current = (def.shape ?? current.shape)?.[String(segment)];
    } else if (def.type === "array" && typeof segment === "number") {
      current = def.element;
    } else {
      return {schema: null, description};
    }
    if (!current) {
      return {schema: null, description};
    }
    unwrap();
  }
  return {schema: current, description};
};

const formatLabel = (prefix: string, segments: Array<string | number>): string => {
  let out = prefix;
  for (const segment of segments) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else {
      out += out === "" ? segment : `.${segment}`;
    }
  }
  return out === "" ? "value" : out;
};

const valueAtPath = (input: unknown, segments: Array<string | number>): unknown => {
  let current: any = input;
  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    current = current[segment as any];
  }
  return current;
};

const describeReceived = (value: unknown): string => {
  if (value === undefined) {
    return "nothing (it is missing)";
  }
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return `the text ${JSON.stringify(value)}`;
  }
  if (typeof value === "number") {
    return `the number ${value}`;
  }
  if (typeof value === "boolean") {
    return `${value}`;
  }
  if (Array.isArray(value)) {
    return "a list";
  }
  if (typeof value === "object") {
    return "an object";
  }
  return String(value);
};

const expectedPhrase = (expected: unknown): string => {
  switch (expected) {
    case "string":
      return "text";
    case "number":
      return "a number";
    case "integer":
      return "a whole number";
    case "boolean":
      return "true or false";
    case "object":
      return "an object";
    case "array":
      return "a list";
    case "null":
      return "null";
    default:
      return `a ${String(expected ?? "value")}`;
  }
};

/**
 * Convert zod's structured issues into sentences. We deliberately do not show
 * zod's raw "Invalid input: expected number, received string" text: it uses
 * programming jargon and does not say where to look or what to change.
 */
const explainZodIssues = (params: {
  issues: any[];
  input: unknown;
  schema: any;
  where: string;
  prefix: string;
}): Problem[] => {
  const {issues, input, schema, where, prefix} = params;
  const out: Problem[] = [];

  for (const issue of issues) {
    const segments: Array<string | number> = issue.path ?? [];
    const label = formatLabel(prefix, segments);
    const raw = valueAtPath(input, segments);
    const info = schemaInfoAtPath(schema, segments);
    const description = info.description ? ` ${info.description}` : "";

    switch (issue.code) {
      case "unrecognized_keys": {
        const keys = (issue.keys ?? []).map((key: string) => `"${key}"`).join(", ");
        const allowed = info.schema
          ? Object.keys(info.schema.def?.shape ?? info.schema.shape ?? {})
          : [];
        const parent = segments.length ? formatLabel(prefix, segments) : prefix;
        const inside =
          parent === "" ? "at the top level of the plan" : `in ${parent}`;
        out.push(
          error(
            "unknown_key",
            where,
            `Unknown setting ${keys} ${inside}.${
              allowed.length
                ? ` Allowed settings here: ${allowed.join(", ")}.`
                : ""
            } Check the spelling, or remove the setting.`,
          ),
        );
        break;
      }
      case "invalid_type": {
        if (raw === undefined) {
          out.push(
            error(
              "missing_value",
              where,
              `${label} is required but missing.${description}`,
            ),
          );
        } else {
          out.push(
            error(
              "wrong_type",
              where,
              `${label} should be ${expectedPhrase(
                issue.expected,
              )}, but it is ${describeReceived(raw)}.${description}`,
            ),
          );
        }
        break;
      }
      case "invalid_value": {
        const options = (issue.values ?? [])
          .map((value: string) => JSON.stringify(value))
          .join(", ");
        out.push(
          error(
            "bad_option",
            where,
            `${label} must be one of: ${options}. It is ${describeReceived(
              raw,
            )}.${description}`,
          ),
        );
        break;
      }
      case "too_small": {
        const limit = issue.minimum;
        const comparator = issue.inclusive === false ? "more than" : "at least";
        if (issue.origin === "string") {
          out.push(
            error(
              "too_short",
              where,
              `${label} must be ${comparator} ${limit} characters long; it is ${String(
                raw ?? "",
              ).length} characters.`,
            ),
          );
        } else if (issue.origin === "array") {
          out.push(
            error(
              "too_few",
              where,
              `${label} must contain ${comparator} ${limit} items; it has ${
                Array.isArray(raw) ? raw.length : 0
              }.`,
            ),
          );
        } else {
          out.push(
            error(
              "too_small",
              where,
              `${label} must be ${comparator} ${limit}; it is ${String(raw)}.`,
            ),
          );
        }
        break;
      }
      case "too_big": {
        const limit = issue.maximum;
        const comparator = issue.inclusive === false ? "less than" : "at most";
        if (issue.origin === "string") {
          out.push(
            error(
              "too_long",
              where,
              `${label} must be ${comparator} ${limit} characters long; it is ${String(
                raw ?? "",
              ).length}. Shorten it.`,
            ),
          );
        } else if (issue.origin === "array") {
          out.push(
            error(
              "too_many",
              where,
              `${label} must contain ${comparator} ${limit} items; it has ${
                Array.isArray(raw) ? raw.length : 0
              }.`,
            ),
          );
        } else {
          out.push(
            error(
              "too_big",
              where,
              `${label} must be ${comparator} ${limit}; it is ${String(raw)}.`,
            ),
          );
        }
        break;
      }
      case "invalid_union": {
        out.push(
          error(
            "wrong_shape",
            where,
            `${label} does not match any allowed form.${description || " Check its type and structure."}`,
          ),
        );
        break;
      }
      case "invalid_format":
      case "custom": {
        out.push(
          error(
            issue.code === "custom" ? "invalid_value" : "bad_format",
            where,
            `${label}: ${issue.message}`,
          ),
        );
        break;
      }
      default: {
        out.push(
          error(
            "invalid_value",
            where,
            `${label} is not valid: ${issue.message}${description}`,
          ),
        );
      }
    }
  }

  return out;
};

/* ------------------------------------------------------------------ */
/* Geometry helpers for overlap checks                                 */
/* ------------------------------------------------------------------ */

const rectsOverlap = (a: Rect, b: Rect): boolean => {
  const xOverlap =
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const yOverlap =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  // A couple of pixels of incidental contact at an edge is not "covering".
  return xOverlap > 2 && yOverlap > 2;
};

const anyRectsOverlap = (a: Rect[], b: Rect[]): boolean =>
  a.some((rectA) => b.some((rectB) => rectsOverlap(rectA, rectB)));

const describeRects = (rects: Rect[]): string => {
  if (rects.length === 0) {
    return "no fixed area";
  }
  return rects
    .map((rect) => {
      const x1 = (rect.x / VIDEO_SPEC.width) * 100;
      const x2 = ((rect.x + rect.width) / VIDEO_SPEC.width) * 100;
      const y1 = (rect.y / VIDEO_SPEC.height) * 100;
      const y2 = ((rect.y + rect.height) / VIDEO_SPEC.height) * 100;
      return `x ${Math.round(x1)}%–${Math.round(x2)}%, y ${Math.round(
        y1,
      )}%–${Math.round(y2)}%`;
    })
    .join("; ");
};

const areaLabel = (footprint: Footprint): string => {
  if (footprint.kind === "blocking") {
    return "the whole frame";
  }
  if (footprint.kind === "background") {
    return "the whole picture";
  }
  return describeRects(footprint.rects);
};

/* ------------------------------------------------------------------ */
/* Words file                                                          */
/* ------------------------------------------------------------------ */

const readJsonFile = (
  filePath: string,
): {ok: true; data: unknown} | {ok: false; message: string} => {
  try {
    let text = fs.readFileSync(filePath, "utf8");
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    return {ok: true, data: JSON.parse(text)};
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      message: `It could not be read as JSON. JSON is picky about commas, quotes and brackets. The parser said: "${detail}".`,
    };
  }
};

const validateWordsFile = (params: {
  rawPath: string;
  planDir: string;
  durationSeconds: number | null;
  fps: number;
}): {words: Word[] | null; problems: Problem[]; absolutePath: string} => {
  const {rawPath, planDir, durationSeconds, fps} = params;
  const problems: Problem[] = [];
  const absolutePath = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(planDir, rawPath);

  if (!isFile(absolutePath)) {
    problems.push(
      error(
        "missing_words_file",
        "words file",
        `meta.words points to "${rawPath}", but there is no file at ${absolutePath}. Put the Whisper words JSON there, or change "words" in the plan to the correct path (relative to the plan file).`,
      ),
    );
    return {words: null, problems, absolutePath};
  }

  const read = readJsonFile(absolutePath);
  if (!read.ok) {
    problems.push(
      error(
        "bad_words_json",
        "words file",
        `The words file at ${absolutePath} is not valid JSON. ${read.message}`,
      ),
    );
    return {words: null, problems, absolutePath};
  }

  const parsed = wordsFileSchema.safeParse(read.data);
  if (!parsed.success) {
    problems.push(
      ...explainZodIssues({
        issues: parsed.error.issues,
        input: read.data,
        schema: wordsFileSchema,
        where: "words file",
        prefix: "words",
      }),
    );
    return {words: null, problems, absolutePath};
  }

  const words = parsed.data as Word[];
  if (words.length === 0) {
    problems.push(
      warning(
        "empty_words",
        "words file",
        "The words file is an empty list. Captions will have nothing to show. Add the Whisper words, or remove the captions event and the words file.",
      ),
    );
  }

  let previous: Word | null = null;
  let previousIndex = -1;
  words.forEach((word, index) => {
    const label = `words[${index}]`;
    const text = word.word.trim();
    if (text === "") {
      problems.push(
        error(
          "empty_word",
          label,
          `Word ${index + 1} is empty. Remove the entry or put the spoken word in "word".`,
        ),
      );
    }
    if (word.start < 0) {
      problems.push(
        error(
          "negative_word_start",
          label,
          `Word ${index + 1} ("${text}") starts at ${sec(
            word.start,
          )}, before the video begins. Set start to 0 or later.`,
        ),
      );
    }
    if (word.end <= word.start) {
      problems.push(
        error(
          "bad_word_end",
          label,
          `Word ${index + 1} ("${text}") ends at ${sec(
            word.end,
          )}, which is not after its start (${sec(
            word.start,
          )}). Make end larger than start.`,
        ),
      );
    }
    if (durationSeconds !== null && durationSeconds > 0) {
      if (word.start >= durationSeconds + 0.02) {
        problems.push(
          error(
            "word_after_video",
            label,
            `Word ${index + 1} ("${text}") starts at ${sec(
              word.start,
            )}, after the video ends at ${sec(
              durationSeconds,
            )}. Trim the words file to the part that is inside the video, or make the video longer.`,
          ),
        );
      } else if (word.end > durationSeconds + 0.05) {
        problems.push(
          error(
            "word_past_end",
            label,
            `Word ${index + 1} ("${text}") ends at ${sec(
              word.end,
            )}, after the video ends at ${sec(
              durationSeconds,
            )}. Trim this word's end time to ${sec(
              durationSeconds,
            )} or make the video longer.`,
          ),
        );
      }
    }
    if (previous) {
      if (word.start < previous.start - 0.001) {
        problems.push(
          error(
            "words_out_of_order",
            label,
            `Word ${index + 1} ("${text}") starts at ${sec(
              word.start,
            )}, before word ${previousIndex + 1} ("${previous.word.trim()}") at ${sec(
              previous.start,
            )}. Sort the words by start time.`,
          ),
        );
      } else {
        const overlap = previous.end - word.start;
        if (overlap > 0.12) {
          problems.push(
            error(
              "words_overlap",
              label,
              `Word ${index + 1} ("${text}") starts at ${sec(
                word.start,
              )}, ${sec(overlap)} before word ${previousIndex + 1} ("${previous.word.trim()}") ends at ${sec(
                previous.end,
              )}. Captions would have two words "active" at once. Make this word start at or after the previous word's end.`,
            ),
          );
        } else if (overlap > 0.035) {
          problems.push(
            warning(
              "words_slight_overlap",
              label,
              `Word ${index + 1} ("${text}") starts ${sec(
                overlap,
              )} before word ${previousIndex + 1} ends. This is small, but if captions flicker, trim the overlap.`,
            ),
          );
        }
      }
    }
    previous = word;
    previousIndex = index;
  });

  void fps;
  return {words: parsed.data as Word[], problems, absolutePath};
};

/* ------------------------------------------------------------------ */
/* Main validation                                                     */
/* ------------------------------------------------------------------ */

type EventForOverlap = {
  index: number;
  type: string;
  t: number;
  dur: number;
  startF: number;
  endF: number;
  footprint: Footprint;
};

export const validatePlanFile = async (
  planInput: string,
  options?: {projectRoot?: string; skipSourceMetadata?: boolean},
): Promise<PlanValidation> => {
  const projectRoot = options?.projectRoot ?? process.cwd();
  const publicDir = publicDirectory(projectRoot);
  const planPath = resolvePlanPath(planInput, projectRoot);
  const problems: Problem[] = [];

  const baseResult = (): PlanValidation => ({
    ok: false,
    planPath,
    projectRoot,
    plan: null,
    words: null,
    wordsPath: null,
    source: null,
    durationSeconds: null,
    durationInFrames: null,
    problems,
  });

  if (!isFile(planPath)) {
    problems.push(
      error(
        "missing_plan",
        "plan file",
        `There is no plan file at ${planPath}. Check the path, or create the plan there. Example: npm run validate -- samples/test-plan.json`,
      ),
    );
    return baseResult();
  }

  const read = readJsonFile(planPath);
  if (!read.ok) {
    problems.push(
      error(
        "bad_plan_json",
        "plan file",
        `The plan at ${planPath} is not valid JSON. ${read.message}`,
      ),
    );
    return baseResult();
  }

  const parsedPlan = planSchema.safeParse(read.data);
  if (!parsedPlan.success) {
    problems.push(
      ...explainZodIssues({
        issues: parsedPlan.error.issues,
        input: read.data,
        schema: planSchema,
        where: "Plan",
        prefix: "",
      }),
    );
    return baseResult();
  }

  const plan = parsedPlan.data;
  const {meta} = plan;
  const planDir = path.dirname(planPath);

  /* ---- basic meta rules ------------------------------------------ */

  if (meta.size.width !== VIDEO_SPEC.width || meta.size.height !== VIDEO_SPEC.height) {
    problems.push(
      error(
        "wrong_size",
        "meta.size",
        `This tool renders vertical 1080x1920 video, but meta.size is ${meta.size.width}x${meta.size.height}. Set it to {"width": 1080, "height": 1920}.`,
      ),
    );
  }
  if (meta.fps !== VIDEO_SPEC.fps) {
    problems.push(
      error(
        "wrong_fps",
        "meta.fps",
        `This tool renders at 30 frames per second, but meta.fps is ${meta.fps}. Set "fps": 30.`,
      ),
    );
  }
  if (!(FONT_NAMES as readonly string[]).includes(meta.font)) {
    problems.push(
      error(
        "unknown_font",
        "meta.font",
        `The font "${meta.font}" is not bundled with Prism. Choose one of: ${FONT_NAMES.join(
          ", ",
        )}.`,
      ),
    );
  }

  let durationSeconds: number | null = null;
  if (meta.end <= meta.start) {
    problems.push(
      error(
        "bad_meta_range",
        "meta.start / meta.end",
        `meta.end (${sec(meta.end)}) must be larger than meta.start (${sec(
          meta.start,
        )}). The rendered video's length is end - start.`,
      ),
    );
  } else {
    durationSeconds = meta.end - meta.start;
    if (durationSeconds < 1 / meta.fps - 1e-9) {
      problems.push(
        error(
          "too_short_video",
          "meta.start / meta.end",
          `The clip is only ${sec(
            durationSeconds,
          )} long, which is less than one frame at 30 fps. Make end - start at least 0.04s.`,
        ),
      );
    }
  }

  /* ---- source video ---------------------------------------------- */

  let source: SourceSummary | null = null;
  const normalizedSource = normalizePublicRelative(meta.source);
  if (!normalizedSource.ok) {
    problems.push(
      error(
        "bad_source_path",
        "meta.source",
        `meta.source is "${meta.source}", which cannot be used. ${normalizedSource.reason} Write it like "source/clip.mp4".`,
      ),
    );
  } else {
    const sourcePath = path.resolve(publicDir, normalizedSource.relative);
    const relativeToPublic = path.relative(publicDir, sourcePath);
    if (relativeToPublic.startsWith("..") || path.isAbsolute(relativeToPublic)) {
      problems.push(
        error(
          "bad_source_path",
          "meta.source",
          `meta.source must stay inside public/. "${meta.source}" points outside it.`,
        ),
      );
    } else if (!isFile(sourcePath)) {
      problems.push(
        error(
          "missing_source",
          "meta.source",
          `There is no file at public/${normalizedSource.relative}. Put the source video there, or change meta.source to the correct file inside public/.`,
        ),
      );
    } else if (!options?.skipSourceMetadata) {
      try {
        const metadata = await getVideoMetadata(sourcePath, {logLevel: "error"});
        const detected: SourceSummary = {
          relativePath: normalizedSource.relative,
          absolutePath: sourcePath,
          fps: metadata.fps,
          durationSeconds: metadata.durationInSeconds ?? 0,
          width: metadata.width,
          height: metadata.height,
        };
        source = detected;
        if (!detected.fps || detected.fps <= 0) {
          problems.push(
            error(
              "bad_source_fps",
              "meta.source",
              `Remotion could not detect the frame rate of public/${normalizedSource.relative}. Re-export the clip at 30 or 60 fps and try again.`,
            ),
          );
        }
        if (meta.start >= detected.durationSeconds - 1 / meta.fps) {
          problems.push(
            error(
              "source_start_past_end",
              "meta.start",
              `meta.start is ${sec(meta.start)}, but the source video at public/${
                normalizedSource.relative
              } ends at ${sec(
                detected.durationSeconds,
              )}. Set meta.start to less than that (and meta.end no later than it).`,
            ),
          );
        }
        if (meta.end > detected.durationSeconds + 0.06) {
          problems.push(
            error(
              "source_end_past_end",
              "meta.end",
              `meta.end is ${sec(meta.end)}, but the source video at public/${
                normalizedSource.relative
              } is only ${sec(
                detected.durationSeconds,
              )} long. Set meta.end to ${sec(
                Math.min(meta.end, detected.durationSeconds),
              )} or less (and keep meta.start lower).`,
            ),
          );
        }
        if (detected.height < VIDEO_SPEC.height) {
          problems.push(
            warning(
              "low_resolution_source",
              "meta.source",
              `The source video is ${detected.width}x${detected.height}, smaller than the 1080x1920 output. Filling a vertical frame crops and upscales it, so it may look soft. Use a higher-resolution clip when you can, or accept the softer, filmic look.`,
            ),
          );
        }
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        problems.push(
          error(
            "unreadable_source",
            "meta.source",
            `Remotion could not read public/${normalizedSource.relative} as a video, so it cannot be trimmed or laid under the effects. Check that the file is a real MP4/MOV/WebM video and is not corrupted. Details: ${detail}`,
          ),
        );
      }
    }
  }

  /* ---- words ----------------------------------------------------- */

  let words: Word[] | null = null;
  let wordsPath: string | null = null;
  if (plan.words) {
    const checked = validateWordsFile({
      rawPath: plan.words,
      planDir,
      durationSeconds,
      fps: meta.fps,
    });
    words = checked.words;
    wordsPath = checked.absolutePath;
    problems.push(...checked.problems);
  }

  /* ---- events ----------------------------------------------------- */

  const eventProblems: Problem[] = [];
  const overlapEvents: EventForOverlap[] = [];
  const hasCaptions = plan.events.some((event) => event.type === "captions");

  if (plan.events.length === 0) {
    problems.push(
      warning(
        "no_events",
        "events",
        "The plan has no events, so the render will only show the source footage. Add events, or remove the video if that is what you want.",
      ),
    );
  }

  plan.events.forEach((event, index) => {
    const type = event.type;
    const contract: ComponentContract | undefined = registry[type];
    const where = `Event ${index + 1} (${type})`;
    const t = event.t;
    const dur = event.dur;

    /* timing */
    let timingOk = true;
    if (t < 0) {
      eventProblems.push(
        error(
          "negative_start",
          where,
          `This event starts at t=${sec(t)}, before the video begins. Set t to 0 or a positive number.`,
        ),
      );
      timingOk = false;
    }
    if (dur <= 0) {
      eventProblems.push(
        error(
          "non_positive_duration",
          where,
          `This event has dur=${sec(dur)}, so it would never appear. Set dur to a positive number of seconds.`,
        ),
      );
      timingOk = false;
    } else if (dur < 1 / meta.fps - 1e-6) {
      eventProblems.push(
        error(
          "under_one_frame",
          where,
          `This event is only ${sec(
            dur,
          )} long, which is less than one frame at 30 fps. Make dur at least 0.04s so at least one frame can show it.`,
        ),
      );
      timingOk = false;
    }

    let startF = 0;
    let endF = 0;
    if (timingOk && durationSeconds !== null) {
      if (t >= durationSeconds - 1e-9) {
        eventProblems.push(
          error(
            "starts_after_end",
            where,
            `This event starts at t=${sec(t)}, but the video ends at ${sec(
              durationSeconds,
            )}. The latest start that can show anything is ${sec(
              Math.max(0, durationSeconds - 1 / meta.fps),
            )} (one frame before the end). Move it earlier or make the video longer.`,
          ),
        );
        timingOk = false;
      } else if (t + dur > durationSeconds + 1e-6) {
        const latestStart = durationSeconds - dur;
        const latestDur = durationSeconds - t;
        eventProblems.push(
          error(
            "runs_past_end",
            where,
            `This event starts at ${sec(t)} and lasts ${sec(
              dur,
            )}, so it ends at ${sec(t + dur)}. The video ends at ${sec(
              durationSeconds,
            )}. Fix: ${
              latestDur > 0
                ? `shorten dur to ${sec(latestDur)} or less`
                : "shorten dur"
            }${
              latestStart >= 0
                ? `, or start t at ${sec(latestStart)} or earlier`
                : ""
            }.`,
          ),
        );
        timingOk = false;
      } else {
        startF = Math.round(t * meta.fps);
        endF = Math.round((t + dur) * meta.fps);
        if (endF - startF < 1) {
          eventProblems.push(
            error(
              "rounds_to_zero_frames",
              where,
              `This event starts at ${sec(t)} and lasts ${sec(
                dur,
              )}, but rounding to 30 fps frames leaves it zero frames long. Move t to a frame boundary (multiples of 0.033s) or make dur slightly longer.`,
            ),
          );
          timingOk = false;
        }
      }
    }

    /* unknown component */
    if (!contract) {
      const available = componentTypeList.map((item: ComponentContract) => item.type);
      const suggestion = nearestName(type, available);
      eventProblems.push(
        error(
          "unknown_type",
          where,
          `"${type}" is not a component this tool knows. Available types: ${available.join(
            ", ",
          )}.${
            suggestion ? ` Did you mean "${suggestion}"?` : ""
          } Check the spelling of "type" (component names use underscores, not spaces or hyphens).`,
        ),
      );
      return;
    }

    /* props */
    const propsInput = event.props ?? {};
    const parsedProps = contract.schema.safeParse(propsInput);
    if (!parsedProps.success) {
      eventProblems.push(
        ...explainZodIssues({
          issues: parsedProps.error.issues,
          input: propsInput,
          schema: contract.schema,
          where,
          prefix: "props",
        }),
      );
      return;
    }
    const props = parsedProps.data;

    /* component-specific context checks */
    try {
      const contextProblems = contract.validate(props, {
        t,
        dur,
        meta,
        words,
        publicDir,
        planDir,
        fileExistsInPublic: (relativePath: string) => {
          const normalized = normalizePublicRelative(relativePath);
          return normalized.ok && isFile(path.resolve(publicDir, normalized.relative));
        },
      });
      for (const issue of contextProblems) {
        eventProblems.push({
          level: issue.level,
          code: "component_rule",
          where,
          message: issue.message,
        });
      }
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      eventProblems.push(
        error(
          "validator_crashed",
          where,
          `The "${type}" settings could not be checked because its validation code failed. This is a bug in the component, not in your plan. Details: ${detail}`,
        ),
      );
    }

    /* footprint for overlap checks */
    if (timingOk) {
      try {
        const footprint = contract.footprint(props, t, dur);
        overlapEvents.push({
          index,
          type,
          t,
          dur,
          startF,
          endF,
          footprint,
        });
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        eventProblems.push(
          error(
            "footprint_crashed",
            where,
            `The screen area for "${type}" could not be worked out, so overlap checks could not run. This is a bug in the component. Details: ${detail}`,
          ),
        );
      }
    }
  });

  if (hasCaptions && !plan.words) {
    // The captions component also reports this when it is asked to validate.
    // Add one plan-level hint only if no captions component error exists yet.
    // (Component validation above already produces the detailed message.)
  }

  problems.push(...eventProblems);

  /* ---- overlaps --------------------------------------------------- */

  for (let i = 0; i < overlapEvents.length; i++) {
    for (let j = i + 1; j < overlapEvents.length; j++) {
      const a = overlapEvents[i];
      const b = overlapEvents[j];
      const overlapStart = Math.max(a.startF, b.startF);
      const overlapEnd = Math.min(a.endF, b.endF);
      if (overlapEnd <= overlapStart) {
        continue;
      }
      const overlapFrom = overlapStart / meta.fps;
      const overlapTo = overlapEnd / meta.fps;
      const ka = a.footprint.kind;
      const kb = b.footprint.kind;
      const labelA = `Event ${a.index + 1} (${a.type}, ${sec(a.t)} to ${sec(
        a.t + a.dur,
      )})`;
      const labelB = `Event ${b.index + 1} (${b.type}, ${sec(b.t)} to ${sec(
        b.t + b.dur,
      )})`;
      const bothText = `They are both on screen from ${sec(overlapFrom)} to ${sec(
        overlapTo,
      )}.`;

      if (ka === "background" && kb === "background") {
        problems.push(
          error(
            "overlap_zoom",
            `Events ${a.index + 1} and ${b.index + 1}`,
            `${labelA} and ${labelB} both zoom the footage at the same time. ${bothText} The picture would be pushed in twice, which looks like a glitch. Move one, or shorten the first so it ends at or before ${sec(
              b.startF / meta.fps,
            )}.`,
          ),
        );
        continue;
      }

      // zoom_punch only touches the footage, so any other overlay may sit on
      // top of it safely.
      if (ka === "background" || kb === "background") {
        continue;
      }

      if (ka === "blocking" || kb === "blocking") {
        const blocking = ka === "blocking" ? a : b;
        const other = ka === "blocking" ? b : a;
        const blockingLabel = `Event ${blocking.index + 1} (${blocking.type})`;
        const otherLabel = `Event ${other.index + 1} (${other.type})`;
        problems.push(
          error(
            "overlap_blocking",
            `Events ${a.index + 1} and ${b.index + 1}`,
            `${blockingLabel} is a full-screen card, so ${otherLabel} would be completely hidden behind it. ${bothText} Fix: end the full-screen card at or before ${sec(
              other.startF / meta.fps,
            )}, or start ${otherLabel} at ${sec(
              blocking.endF / meta.fps,
            )} or later.`,
          ),
        );
        continue;
      }

      if (ka === "solid" && kb === "solid") {
        if (!anyRectsOverlap(a.footprint.rects, b.footprint.rects)) {
          continue;
        }
        const special =
          a.type === "captions" && b.type === "captions"
            ? " Both are captions, so the same words would be printed twice in the same area."
            : "";
        problems.push(
          error(
            "overlap_solid",
            `Events ${a.index + 1} and ${b.index + 1}`,
            `${labelA} covers ${areaLabel(
              a.footprint,
            )}. ${labelB} covers ${areaLabel(
              b.footprint,
            )}. ${bothText} Their boxes overlap, so one would cover the other.${special} Move one of them to a free area (change its pos or position), or change the times so they are not on screen together.`,
          ),
        );
        continue;
      }

      if (ka === "ink" && kb === "ink") {
        if (!anyRectsOverlap(a.footprint.rects, b.footprint.rects)) {
          continue;
        }
        problems.push(
          warning(
            "overlap_ink",
            `Events ${a.index + 1} and ${b.index + 1}`,
            `${labelA} covers ${areaLabel(
              a.footprint,
            )}. ${labelB} covers ${areaLabel(
              b.footprint,
            )}. ${bothText} Two hand-drawn doodles crossing each other can look messy. If this is deliberate, ignore this; otherwise move one or shorten the overlap.`,
          ),
        );
        continue;
      }

      // A solid object and a line-art doodle are allowed to overlap: a circle
      // around a word or an underline under a sticker is a deliberate choice.
    }
  }

  /* ---- wrap up ---------------------------------------------------- */

  const errors = problems.filter((problem) => problem.level === "error");
  const durationInFrames =
    durationSeconds !== null ? Math.round(durationSeconds * meta.fps) : null;

  return {
    ok: errors.length === 0,
    planPath,
    projectRoot,
    plan,
    words,
    wordsPath,
    source,
    durationSeconds,
    durationInFrames,
    problems,
  };
};

/** Levenshtein distance for "did you mean" suggestions. */
const editDistance = (a: string, b: string): number => {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix: number[][] = Array.from({length: rows}, () =>
    Array.from({length: cols}, () => 0),
  );
  for (let i = 0; i < rows; i++) matrix[i][0] = i;
  for (let j = 0; j < cols; j++) matrix[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }
  return matrix[a.length][b.length];
};

const nearestName = (value: string, options: string[]): string | null => {
  let best: string | null = null;
  let bestScore = Infinity;
  const normalized = value.toLowerCase().replace(/[\s-]+/g, "_");
  for (const option of options) {
    const score = editDistance(normalized, option);
    if (score < bestScore) {
      bestScore = score;
      best = option;
    }
  }
  const threshold = Math.max(1, Math.floor(value.length / 2));
  return bestScore <= threshold ? best : null;
};

/**
 * Format a validation result for the terminal. Kept here so validate, render
 * and frames all speak with the same voice.
 */
export const printValidationReport = (
  result: PlanValidation,
  options?: {quietWhenValid?: boolean},
): void => {
  const errors = result.problems.filter((p) => p.level === "error");
  const warnings = result.problems.filter((p) => p.level === "warning");

  console.log(`Plan: ${path.relative(process.cwd(), result.planPath) || result.planPath}`);
  if (result.plan) {
    const meta = result.plan.meta;
    const frames =
      result.durationInFrames !== null ? `${result.durationInFrames} frames` : "? frames";
    console.log(
      `Video: ${meta.size.width}x${meta.size.height}, ${meta.fps} fps, ${
        result.durationSeconds !== null ? sec(result.durationSeconds) : "?"
      } (${frames}), ${result.plan.events.length} event${
        result.plan.events.length === 1 ? "" : "s"
      }`,
    );
  }

  for (const problem of result.problems) {
    const tag = problem.level === "error" ? "ERROR" : "WARN ";
    console.log(`\n${tag} [${problem.where}]\n  ${problem.message}`);
  }

  if (errors.length === 0) {
    if (!options?.quietWhenValid || warnings.length > 0) {
      console.log(
        `\nOK — the plan is valid${warnings.length ? ` (${warnings.length} warning${
          warnings.length === 1 ? "" : "s"
        })` : ""}.`,
      );
    }
    return;
  }

  console.log(
    `\nFAILED — ${errors.length} error${errors.length === 1 ? "" : "s"}${
      warnings.length ? ` and ${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : ""
    } found. Fix the errors above and run validate again.`,
  );
};

export {round2};
