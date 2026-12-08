import "server-only";
import { sql } from "drizzle-orm";
import { bottleImages, bottles, expressionReleases, expressions } from "@/db/schema";

/** The bottle's own primary photo row, as the subselect every Journal photo uses. Needs `bottles`, `expressionReleases` and `expressions` joined. */
const ownPhoto = sql`from ${bottleImages} where ${bottleImages.bottleId} = ${bottles.id} order by ${bottleImages.isPrimary} desc, ${bottleImages.sortOrder}, ${bottleImages.id} limit 1`;

/** The bottle's own photo, then its release's, then its label's (a pour with no bottle: the label's). Thumbnail preferred to the full file. */
export const photoPathSql = sql<string | null>`coalesce((select coalesce(${bottleImages.thumbPath}, ${bottleImages.filePath}) ${ownPhoto}), ${expressionReleases.photoThumbPath}, ${expressionReleases.photoPath}, ${expressions.photoThumbPath}, ${expressions.photoPath})`;

/** Whether the photo `photoPathSql` chose is a cutout (null: not yet known). Same order, so the flag belongs to the photo actually shown. */
export const photoIsCutoutSql = sql<boolean | null>`case
  when exists (select 1 from ${bottleImages} where ${bottleImages.bottleId} = ${bottles.id}) then (select ${bottleImages.isCutout} ${ownPhoto})
  when coalesce(${expressionReleases.photoThumbPath}, ${expressionReleases.photoPath}) is not null then ${expressionReleases.photoIsCutout}
  else ${expressions.photoIsCutout} end`;
