import { hasColumn, hasTable } from "../lib/schema.js";

export async function delistingReady() {
  return (await hasColumn("edu_courses", "delisted_at")) && (await hasTable("edu_delisted_course_passes"));
}

/** Trusted SQL aliases only. Existing passes are explicitly captured at delisting. */
export const publicOrGrandfatheredPass = (course: string, subscription: string) =>
  `(${course}.status = 'published' OR (${course}.delisted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM edu_delisted_course_passes dp WHERE dp.course_id = ${course}.id AND dp.subscription_id = ${subscription}.id
  )))`;
