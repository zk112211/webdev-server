import type { Model } from "mongoose";
import db from "./index";
import {
  AssignmentModel,
  CourseModel,
  EnrollmentModel,
  ModuleModel,
  UserModel,
} from "./models";

const SEEDS: [Model<any>, object[]][] = [
  [UserModel, db.users],
  [CourseModel, db.courses],
  [ModuleModel, db.modules],
  [AssignmentModel, db.assignments],
  [EnrollmentModel, db.enrollments],
];

/**
 * Fill each empty collection with the JSON starter data, so a fresh
 * database (local Docker or Atlas) has the same users and courses as before.
 * Collections that already have documents are left alone.
 */
export default async function seedIfEmpty() {
  for (const [Model, docs] of SEEDS) {
    await Model.init(); // make sure unique indexes exist before inserting
    if ((await Model.estimatedDocumentCount()) > 0) continue;
    // ordered: false so one duplicate (the seed data has two users named
    // nick_fury) is skipped instead of stopping the rest
    const skipped = await Model.insertMany(docs, { ordered: false })
      .then(() => 0)
      .catch((e) => e.writeErrors?.length ?? 0);
    console.log(`Seeded ${Model.modelName}: ${docs.length - skipped} inserted, ${skipped} skipped`);
  }
}
