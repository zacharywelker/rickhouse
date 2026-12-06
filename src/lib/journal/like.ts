/** A literal substring pattern using Postgres LIKE's default backslash escape. */
export function likePattern(term: string): string {
  return `%${term.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`;
}
