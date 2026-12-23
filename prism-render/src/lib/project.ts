import fs from "node:fs";
import path from "node:path";

/**
 * Locate the prism-render project root. Commands are normally run from the
 * project folder with `npm run ...`; walking up a few folders also makes
 * `npx tsx src/cli/validate.ts` work from a subfolder. We refuse to guess if no
 * prism-render package.json is found, because reading the wrong folder would
 * produce confusing "file not found" messages.
 */
export const findProjectRoot = (start: string = process.cwd()): string | null => {
  let current = path.resolve(start);
  for (let depth = 0; depth < 6; depth++) {
    const packageJson = path.join(current, "package.json");
    try {
      if (fs.existsSync(packageJson)) {
        const parsed = JSON.parse(fs.readFileSync(packageJson, "utf8")) as {
          name?: string;
        };
        if (parsed.name === "prism-render") {
          return current;
        }
      }
    } catch {
      // A broken package.json higher up should not stop us looking further.
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return null;
};

export const publicDirectory = (projectRoot: string): string =>
  path.join(projectRoot, "public");

/**
 * Turn a user-supplied path into an absolute plan path. Relative paths are
 * tried from the current working directory first (how people normally type
 * them) and then from the project root.
 */
export const resolvePlanPath = (input: string, projectRoot: string): string => {
  if (path.isAbsolute(input)) {
    return path.resolve(input);
  }
  const fromCwd = path.resolve(process.cwd(), input);
  if (fs.existsSync(fromCwd)) {
    return fromCwd;
  }
  return path.resolve(projectRoot, input);
};

/**
 * A path inside public/ must be relative to public/, must not climb out, and
 * must not include the "public/" prefix. This keeps meta.source, sticker assets
 * and preview assets unambiguous and stops a plan from reading arbitrary files.
 */
export const normalizePublicRelative = (
  raw: string,
): {ok: true; relative: string} | {ok: false; reason: string} => {
  const value = raw.trim().replace(/\\/g, "/");
  if (value === "") {
    return {ok: false, reason: "It is empty."};
  }
  if (path.isAbsolute(raw) || /^[a-zA-Z]:\//.test(value)) {
    return {
      ok: false,
      reason:
        "It is an absolute path. Paths in public/ must be relative to public/ (for example source/clip.mp4).",
    };
  }
  if (value.startsWith("public/")) {
    return {
      ok: false,
      reason:
        "It starts with 'public/'. Leave that prefix out; the tool already looks inside public/.",
    };
  }
  const clean = path.posix.normalize(value);
  if (clean.startsWith("../") || clean === ".." || clean.includes("/../")) {
    return {
      ok: false,
      reason: "It climbs out of public/ with '..'. Keep assets inside public/.",
    };
  }
  if (clean.startsWith("/")) {
    return {
      ok: false,
      reason: "It starts with a slash. Use a path relative to public/ instead.",
    };
  }
  return {ok: true, relative: clean};
};

/** True when the file exists and is a regular file. */
export const isFile = (candidate: string): boolean => {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
};
