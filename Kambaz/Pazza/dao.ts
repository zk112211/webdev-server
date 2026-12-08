import {
  AnswerModel,
  CourseMetaModel,
  DiscussionModel,
  FolderModel,
  PostModel,
  PrefsModel,
} from "./model";

export const DEFAULT_FOLDERS = [
  "hw1",
  "hw2",
  "hw3",
  "hw4",
  "hw5",
  "hw6",
  "project",
  "exam",
  "logistics",
  "other",
  "office_hours",
];

const INSTRUCTOR_ROLES = ["FACULTY", "TA", "ADMIN"];
export const isInstructor = (user) =>
  !!user && INSTRUCTOR_ROLES.includes(user.role);

export function canSeePost(post, user) {
  if (!user) return false;
  if (post.visibility !== "SELECTED") return true;
  if (post.author === user._id) return true;
  if ((post.visibleTo || []).includes(user._id)) return true;
  return !!post.visibleToInstructors && isInstructor(user);
}

export default function PazzaDao() {
  // ---------- folders ----------
  async function findFolders(course) {
    // create the default folders the first time a course's Pazza is opened,
    // and only then: an instructor may later delete all of them
    const meta = await CourseMetaModel.findById(course).lean();
    if (!meta?.foldersSeeded) {
      const count = await FolderModel.countDocuments({ course });
      if (count === 0) {
        await FolderModel.insertMany(
          DEFAULT_FOLDERS.map((name, order) => ({ course, name, order })),
        );
      }
      await CourseMetaModel.updateOne(
        { _id: course },
        { $set: { foldersSeeded: true } },
        { upsert: true },
      );
    }
    return FolderModel.find({ course }).sort({ order: 1 }).lean();
  }
  async function createFolder(course, name) {
    const last = await FolderModel.findOne({ course }).sort({ order: -1 });
    return FolderModel.create({ course, name, order: (last?.order ?? -1) + 1 });
  }
  const findFolder = (folderId) => FolderModel.findById(folderId).lean();
  const renameFolder = (folderId, name) =>
    FolderModel.findByIdAndUpdate(folderId, { name }, { returnDocument: "after" }).lean();
  async function deleteFolders(course, ids) {
    await FolderModel.deleteMany({ course, _id: { $in: ids } });
    // drop the deleted folders from posts that referenced them
    await PostModel.updateMany(
      { course, folders: { $in: ids } },
      { $pull: { folders: { $in: ids } } },
    );
  }

  // ---------- posts ----------
  async function findPostsForCourse(course, user) {
    const posts = await PostModel.find({ course }).sort({ createdAt: -1 }).lean();
    const visible = posts.filter((p) => canSeePost(p, user));
    const ids = visible.map((p) => p._id);
    const answers = await AnswerModel.find({ post: { $in: ids } })
      .select("post kind")
      .lean();
    return visible.map((p) => ({
      ...p,
      viewCount: p.viewers?.length ?? 0,
      unread: !(p.viewers || []).includes(user._id),
      hasStudentAnswer: answers.some((a) => a.post === p._id && a.kind === "STUDENT"),
      hasInstructorAnswer: answers.some(
        (a) => a.post === p._id && a.kind === "INSTRUCTOR",
      ),
      viewers: undefined,
    }));
  }
  const findPost = (postId) => PostModel.findById(postId).lean();
  const createPost = (post) => PostModel.create(post);
  const updatePost = (postId, updates) =>
    PostModel.findByIdAndUpdate(postId, updates, { returnDocument: "after" }).lean();
  async function deletePost(postId) {
    await AnswerModel.deleteMany({ post: postId });
    await DiscussionModel.deleteMany({ post: postId });
    await PostModel.deleteOne({ _id: postId });
  }
  const markViewed = (postId, userId) =>
    PostModel.updateOne({ _id: postId }, { $addToSet: { viewers: userId } });

  // ---------- answers ----------
  const findAnswersForPost = (postId) =>
    AnswerModel.find({ post: postId }).sort({ createdAt: 1 }).lean();
  const findAnswer = (answerId) => AnswerModel.findById(answerId).lean();
  const createAnswer = (answer) => AnswerModel.create(answer);
  const updateAnswer = (answerId, content) =>
    AnswerModel.findByIdAndUpdate(answerId, { content }, { returnDocument: "after" }).lean();
  const deleteAnswer = (answerId) => AnswerModel.deleteOne({ _id: answerId });

  // ---------- follow-up discussions & replies ----------
  const findDiscussionsForPost = (postId) =>
    DiscussionModel.find({ post: postId }).sort({ createdAt: 1 }).lean();
  const findDiscussion = (id) => DiscussionModel.findById(id).lean();
  const createDiscussion = (d) => DiscussionModel.create(d);
  const updateDiscussion = (id, updates) =>
    DiscussionModel.findByIdAndUpdate(id, updates, { returnDocument: "after" }).lean();
  async function deleteDiscussion(id) {
    // delete the whole subtree of replies
    const toDelete = [id];
    let frontier = [id];
    while (frontier.length) {
      const children = await DiscussionModel.find({ parent: { $in: frontier } })
        .select("_id")
        .lean();
      frontier = children.map((c) => c._id);
      toDelete.push(...frontier);
    }
    await DiscussionModel.deleteMany({ _id: { $in: toDelete } });
  }

  // ---------- per-user settings ----------
  const PREF_KEYS = ["selectedFolder", "showPostList", "collapsedGroups"];
  async function findPrefs(user, course) {
    const prefs = await PrefsModel.findById(`${user}:${course}`).lean();
    return {
      selectedFolder: prefs?.selectedFolder ?? null,
      showPostList: prefs?.showPostList ?? true,
      collapsedGroups: prefs?.collapsedGroups ?? [],
    };
  }
  async function updatePrefs(user, course, updates) {
    const $set = Object.fromEntries(
      Object.entries(updates).filter(([k]) => PREF_KEYS.includes(k)),
    );
    await PrefsModel.updateOne(
      { _id: `${user}:${course}` },
      { $set: { ...$set, user, course } },
      { upsert: true },
    );
    return findPrefs(user, course);
  }

  // ---------- class at a glance ----------
  async function statsForCourse(course, user) {
    const posts = await findPostsForCourse(course, user);
    const ids = posts.map((p) => p._id);
    const answers = await AnswerModel.find({ post: { $in: ids } })
      .select("kind")
      .lean();
    return {
      unread: posts.filter((p) => p.unread).length,
      unanswered: posts.filter(
        (p) => p.type === "QUESTION" && !p.hasStudentAnswer && !p.hasInstructorAnswer,
      ).length,
      total: posts.length,
      instructorResponses: answers.filter((a) => a.kind === "INSTRUCTOR").length,
      studentResponses: answers.filter((a) => a.kind === "STUDENT").length,
    };
  }

  return {
    findFolders,
    createFolder,
    findFolder,
    renameFolder,
    deleteFolders,
    findPostsForCourse,
    findPost,
    createPost,
    updatePost,
    deletePost,
    markViewed,
    findAnswersForPost,
    findAnswer,
    createAnswer,
    updateAnswer,
    deleteAnswer,
    findDiscussionsForPost,
    findDiscussion,
    createDiscussion,
    updateDiscussion,
    deleteDiscussion,
    statsForCourse,
    findPrefs,
    updatePrefs,
  };
}
