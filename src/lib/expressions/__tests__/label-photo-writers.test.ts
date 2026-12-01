import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `expressions.photo_path`, `photo_thumb_path` and `photo_is_cutout` are a pointer to the label's hero photo (phase 5B). They
 * are right only if every change goes through src/lib/expressions/label-photos.ts, which rewrites them from the gallery. This
 * fails when any other file updates them in an `update(expressions)` statement. (It reads statements as text: a photo column
 * put into a variable first and passed to `.set(...)` would slip past it, which is why merge.ts is also covered by its own
 * integration test.)
 */
const ALLOWED = new Set(["src/lib/expressions/label-photos.ts", "src/db/schema.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("who writes the label's photo pointer", () => {
  it("only label-photos.ts writes expressions.photo_*", () => {
    const root = process.cwd();
    const offenders: string[] = [];
    for (const file of sourceFiles(join(root, "src"))) {
      const path = relative(root, file);
      if (ALLOWED.has(path)) continue;
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/\.update\(\s*expressions\s*\)/g)) {
        // The statement: up to the first semicolon, at most 800 characters.
        const statement = text.slice(match.index, match.index + 800).split(";")[0] ?? "";
        if (/photo(?:Path|ThumbPath|IsCutout)/.test(statement)) offenders.push(path);
      }
    }
    expect(offenders).toEqual([]);
  });
});
