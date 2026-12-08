import mongoose from "mongoose";
import { v4 as uuidv4 } from "uuid";

// String _ids (uuid) so they line up with the string ids already used by
// users, courses and enrollments in the JSON database.
const id = { type: String, default: () => uuidv4() };

const folderSchema = new mongoose.Schema(
  {
    _id: id,
    course: { type: String, required: true, index: true },
    name: { type: String, required: true },
    order: { type: Number, default: 0 },
  },
  { collection: "pazza_folders" },
);

const postSchema = new mongoose.Schema(
  {
    _id: id,
    course: { type: String, required: true, index: true },
    type: { type: String, enum: ["QUESTION", "NOTE"], default: "QUESTION" },
    summary: { type: String, required: true, maxlength: 100 },
    details: { type: String, required: true },
    folders: [String], // folder _ids
    author: { type: String, required: true },
    authorName: String,
    authorRole: String,
    // ALL = entire class; SELECTED = only author + visibleTo (+ instructors if flagged)
    visibility: { type: String, enum: ["ALL", "SELECTED"], default: "ALL" },
    visibleTo: [String],
    visibleToInstructors: { type: Boolean, default: false },
    viewers: [String], // user ids that opened the post
  },
  { collection: "pazza_posts", timestamps: true },
);

const answerSchema = new mongoose.Schema(
  {
    _id: id,
    post: { type: String, required: true, index: true },
    course: { type: String, required: true, index: true },
    kind: { type: String, enum: ["STUDENT", "INSTRUCTOR"], required: true },
    content: { type: String, required: true },
    author: { type: String, required: true },
    authorName: String,
    authorRole: String,
    aiAssisted: { type: Boolean, default: false },
  },
  { collection: "pazza_answers", timestamps: true },
);

// Follow-up discussions and their nested replies share one collection:
// a discussion has parent = null, a reply points at its discussion or reply.
const discussionSchema = new mongoose.Schema(
  {
    _id: id,
    post: { type: String, required: true, index: true },
    course: { type: String, required: true },
    parent: { type: String, default: null },
    text: { type: String, required: true },
    resolved: { type: Boolean, default: false },
    author: { type: String, required: true },
    authorName: String,
    authorRole: String,
  },
  { collection: "pazza_discussions", timestamps: true },
);

// Per-course bookkeeping (e.g. whether the default folders were created, so
// deleting every folder doesn't bring the defaults back).
const courseMetaSchema = new mongoose.Schema(
  {
    _id: String, // course id
    foldersSeeded: { type: Boolean, default: false },
  },
  { collection: "pazza_courses", versionKey: false },
);

// Per-user, per-course UI settings so selections survive logout/login.
const prefsSchema = new mongoose.Schema(
  {
    _id: String, // `${user}:${course}`
    user: { type: String, required: true },
    course: { type: String, required: true },
    selectedFolder: { type: String, default: null },
    showPostList: { type: Boolean, default: true },
    collapsedGroups: { type: [String], default: [] },
  },
  { collection: "pazza_prefs", versionKey: false },
);

export const FolderModel = mongoose.model("PazzaFolder", folderSchema);
export const CourseMetaModel = mongoose.model("PazzaCourseMeta", courseMetaSchema);
export const PrefsModel = mongoose.model("PazzaPrefs", prefsSchema);
export const PostModel = mongoose.model("PazzaPost", postSchema);
export const AnswerModel = mongoose.model("PazzaAnswer", answerSchema);
export const DiscussionModel = mongoose.model(
  "PazzaDiscussion",
  discussionSchema,
);
