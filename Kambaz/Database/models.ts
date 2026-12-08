import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";

// String uuid _ids keep the ids from the JSON seed data ("123", "RS101", ...)
// valid. strict: false keeps any extra fields the client sends (e.g. an
// assignment's "until" date) instead of silently dropping them.
const options = { strict: false, versionKey: false } as const;
const id = { type: String, default: () => uuidv4() };

const userSchema = new mongoose.Schema(
  {
    _id: id,
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    firstName: String,
    lastName: String,
    email: String,
    role: {
      type: String,
      enum: ["STUDENT", "FACULTY", "TA", "ADMIN", "USER"],
      default: "STUDENT",
    },
  },
  { ...options, collection: "users" },
);

const courseSchema = new mongoose.Schema(
  { _id: id, name: String, number: String },
  { ...options, collection: "courses" },
);

const moduleSchema = new mongoose.Schema(
  { _id: id, name: String, course: { type: String, index: true } },
  { ...options, collection: "modules" },
);

const assignmentSchema = new mongoose.Schema(
  { _id: id, title: String, course: { type: String, index: true } },
  { ...options, collection: "assignments" },
);

const enrollmentSchema = new mongoose.Schema(
  {
    _id: id,
    user: { type: String, required: true },
    course: { type: String, required: true },
  },
  { ...options, collection: "enrollments" },
);
enrollmentSchema.index({ user: 1, course: 1 }, { unique: true });

export const UserModel = mongoose.model("User", userSchema);
export const CourseModel = mongoose.model("Course", courseSchema);
export const ModuleModel = mongoose.model("Module", moduleSchema);
export const AssignmentModel = mongoose.model("Assignment", assignmentSchema);
export const EnrollmentModel = mongoose.model("Enrollment", enrollmentSchema);
