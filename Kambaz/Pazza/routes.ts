import PazzaDao, { canSeePost, isInstructor } from "./dao";
import UsersDao from "../Users/dao";
import CoursesDao from "../Courses/dao";
import EnrollmentsDao from "../Enrollments/dao";
import { AiUnavailableError, AiUpstreamError, draftAnswer, findSimilarPosts } from "./ai";

const userName = (u) => `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.username;
const authorFields = (u) => ({
  author: u._id,
  authorName: userName(u),
  authorRole: u.role,
});

export default function PazzaRoutes(app) {
  const dao = PazzaDao();
  const usersDao = UsersDao();
  const coursesDao = CoursesDao();
  const enrollmentsDao = EnrollmentsDao();

  // Wraps async handlers so a rejected promise becomes a 500 instead of a crash.
  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof AiUnavailableError) {
        res.status(503).json({ message: e.message });
        return;
      }
      if (e instanceof AiUpstreamError) {
        res.status(502).json({ message: e.message });
        return;
      }
      console.error(e);
      res.status(500).json({ message: e.message || "Server error" });
    }
  };

  const isEnrolled = (userId, courseId) => enrollmentsDao.isEnrolled(userId, courseId);
  async function courseMembers(courseId) {
    const ids = (await enrollmentsDao.findEnrollmentsForCourse(courseId)).map((e) => e.user);
    return usersDao.findUsersByIds(ids);
  }

  // Returns the signed-in user if they belong to the course, otherwise responds.
  async function requireMember(req, res, courseId) {
    const user = req.session["currentUser"];
    if (!user) {
      res.status(401).json({ message: "Sign in first" });
      return null;
    }
    if (user.role !== "ADMIN" && !(await isEnrolled(user._id, courseId))) {
      res.status(403).json({ message: "Not enrolled in this course" });
      return null;
    }
    return user;
  }
  async function requireInstructor(req, res, courseId) {
    const user = await requireMember(req, res, courseId);
    if (!user) return null;
    if (!isInstructor(user)) {
      res.status(403).json({ message: "Instructors only" });
      return null;
    }
    return user;
  }
  const canModify = (doc, user) => doc.author === user._id || isInstructor(user);

  // Loads a post and checks the current user may see it.
  async function loadPost(req, res, postId) {
    const post = await dao.findPost(postId);
    if (!post) {
      res.status(404).json({ message: "Post not found" });
      return {};
    }
    const user = await requireMember(req, res, post.course);
    if (!user) return {};
    if (!canSeePost(post, user)) {
      res.status(403).json({ message: "You cannot see this post" });
      return {};
    }
    return { post, user };
  }

  // ---------- course members (for "Individual Students / Instructors") ----------
  app.get(
    "/api/courses/:cid/pazza/users",
    handle(async (req, res) => {
      if (!(await requireMember(req, res, req.params.cid))) return;
      const members = await courseMembers(req.params.cid);
      res.json(members.map((u) => ({ _id: u._id, name: userName(u), role: u.role })));
    }),
  );

  // ---------- per-user settings (folder filter, list toggle, collapsed groups) ----------
  app.get(
    "/api/courses/:cid/pazza/prefs",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      res.json(await dao.findPrefs(user._id, req.params.cid));
    }),
  );
  app.put(
    "/api/courses/:cid/pazza/prefs",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      res.json(await dao.updatePrefs(user._id, req.params.cid, req.body || {}));
    }),
  );

  // ---------- folders ----------
  app.get(
    "/api/courses/:cid/pazza/folders",
    handle(async (req, res) => {
      if (!(await requireMember(req, res, req.params.cid))) return;
      res.json(await dao.findFolders(req.params.cid));
    }),
  );
  app.post(
    "/api/courses/:cid/pazza/folders",
    handle(async (req, res) => {
      if (!(await requireInstructor(req, res, req.params.cid))) return;
      const name = (req.body.name || "").trim();
      if (!name) {
        res.status(400).json({ message: "Folder name is required" });
        return;
      }
      res.json(await dao.createFolder(req.params.cid, name));
    }),
  );
  app.post(
    "/api/courses/:cid/pazza/folders/delete",
    handle(async (req, res) => {
      if (!(await requireInstructor(req, res, req.params.cid))) return;
      await dao.deleteFolders(req.params.cid, req.body.ids || []);
      res.json(await dao.findFolders(req.params.cid));
    }),
  );
  app.put(
    "/api/pazza/folders/:fid",
    handle(async (req, res) => {
      const folder = await dao.findFolder(req.params.fid);
      if (!folder) {
        res.sendStatus(404);
        return;
      }
      if (!(await requireInstructor(req, res, folder.course))) return;
      const name = (req.body.name || "").trim();
      if (!name) {
        res.status(400).json({ message: "Folder name is required" });
        return;
      }
      res.json(await dao.renameFolder(req.params.fid, name));
    }),
  );

  // ---------- posts ----------
  app.get(
    "/api/courses/:cid/pazza/posts",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      res.json(await dao.findPostsForCourse(req.params.cid, user));
    }),
  );

  function validatePost(body) {
    const errors: Record<string, string> = {};
    if (!body.summary?.trim()) errors.summary = "Summary is required";
    else if (body.summary.length > 100) errors.summary = "Summary must be 100 characters or less";
    const text = (body.details || "").replace(/<[^>]+>/g, "").trim();
    if (!text) errors.details = "Details are required";
    if (!body.folders?.length) errors.folders = "Select at least one folder";
    if (body.visibility === "SELECTED" && !body.visibleTo?.length && !body.visibleToInstructors)
      errors.visibleTo = "Select at least one person";
    return errors;
  }
  const postFields = (b) => ({
    type: b.type === "NOTE" ? "NOTE" : "QUESTION",
    summary: b.summary.trim(),
    details: b.details,
    folders: b.folders,
    visibility: b.visibility === "SELECTED" ? "SELECTED" : "ALL",
    visibleTo: b.visibility === "SELECTED" ? b.visibleTo || [] : [],
    visibleToInstructors: b.visibility === "SELECTED" && !!b.visibleToInstructors,
  });

  app.post(
    "/api/courses/:cid/pazza/posts",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      const errors = validatePost(req.body);
      if (Object.keys(errors).length) {
        res.status(400).json({ message: "Missing required fields", errors });
        return;
      }
      const post = await dao.createPost({
        ...postFields(req.body),
        course: req.params.cid,
        ...authorFields(user),
        viewers: [user._id],
      });
      res.json(post);
    }),
  );

  // Full post: the post itself, its answers and follow-up discussions.
  app.get(
    "/api/pazza/posts/:pid",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      await dao.markViewed(post._id, user._id);
      const viewers = new Set([...(post.viewers || []), user._id]);
      res.json({
        ...post,
        viewers: undefined,
        viewCount: viewers.size,
        answers: await dao.findAnswersForPost(post._id),
        discussions: await dao.findDiscussionsForPost(post._id),
      });
    }),
  );
  app.put(
    "/api/pazza/posts/:pid",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      if (!canModify(post, user)) {
        res.status(403).json({ message: "Only the author or instructors can edit" });
        return;
      }
      const merged = { ...post, ...req.body };
      const errors = validatePost(merged);
      if (Object.keys(errors).length) {
        res.status(400).json({ message: "Missing required fields", errors });
        return;
      }
      res.json(await dao.updatePost(post._id, postFields(merged)));
    }),
  );
  app.delete(
    "/api/pazza/posts/:pid",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      if (!canModify(post, user)) {
        res.status(403).json({ message: "Only the author or instructors can delete" });
        return;
      }
      await dao.deletePost(post._id);
      res.sendStatus(200);
    }),
  );

  // ---------- answers ----------
  app.post(
    "/api/pazza/posts/:pid/answers",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      if (post.type !== "QUESTION") {
        res.status(400).json({ message: "Only questions can be answered" });
        return;
      }
      if (!(req.body.content || "").replace(/<[^>]+>/g, "").trim()) {
        res.status(400).json({ message: "Answer cannot be empty" });
        return;
      }
      const kind = isInstructor(user) ? "INSTRUCTOR" : "STUDENT";
      // one student answer and one instructor answer per question; after that
      // it is edited collaboratively
      const existing = await dao.findAnswersForPost(post._id);
      if (existing.some((a) => a.kind === kind)) {
        res.status(409).json({
          message: `This question already has ${kind === "INSTRUCTOR" ? "an instructor" : "a student"} answer; edit it instead`,
        });
        return;
      }
      const answer = await dao.createAnswer({
        post: post._id,
        course: post.course,
        kind,
        content: req.body.content,
        aiAssisted: !!req.body.aiAssisted,
        ...authorFields(user),
      });
      res.json(answer);
    }),
  );
  async function loadAnswer(req, res) {
    const answer = await dao.findAnswer(req.params.aid);
    if (!answer) {
      res.sendStatus(404);
      return {};
    }
    const { post, user } = await loadPost(req, res, answer.post);
    if (!post) return {};
    // students can't touch instructor answers, even their "own" section
    const allowed =
      answer.kind === "INSTRUCTOR" ? isInstructor(user) : canModify(answer, user);
    if (!allowed) {
      res.status(403).json({ message: "Not allowed" });
      return {};
    }
    return { answer };
  }
  app.put(
    "/api/pazza/answers/:aid",
    handle(async (req, res) => {
      const { answer } = await loadAnswer(req, res);
      if (!answer) return;
      res.json(await dao.updateAnswer(answer._id, req.body.content));
    }),
  );
  app.delete(
    "/api/pazza/answers/:aid",
    handle(async (req, res) => {
      const { answer } = await loadAnswer(req, res);
      if (!answer) return;
      await dao.deleteAnswer(answer._id);
      res.sendStatus(200);
    }),
  );

  // ---------- follow-up discussions ----------
  app.post(
    "/api/pazza/posts/:pid/discussions",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      const text = (req.body.text || "").trim();
      if (!text) {
        res.status(400).json({ message: "Text is required" });
        return;
      }
      const parent = req.body.parent || null;
      if (parent) {
        const p = await dao.findDiscussion(parent);
        if (!p || p.post !== post._id) {
          res.status(400).json({ message: "Reply target is not part of this post" });
          return;
        }
      }
      res.json(
        await dao.createDiscussion({
          post: post._id,
          course: post.course,
          parent,
          text,
          ...authorFields(user),
        }),
      );
    }),
  );
  async function loadDiscussion(req, res, { authorOnly }) {
    const d = await dao.findDiscussion(req.params.did);
    if (!d) {
      res.sendStatus(404);
      return {};
    }
    const { post, user } = await loadPost(req, res, d.post);
    if (!post) return {};
    if (authorOnly && !canModify(d, user)) {
      res.status(403).json({ message: "Not allowed" });
      return {};
    }
    return { d, user };
  }
  app.put(
    "/api/pazza/discussions/:did",
    handle(async (req, res) => {
      // anyone in the thread may toggle resolved; only author/instructor edits text
      const editingText = req.body.text !== undefined;
      const { d } = await loadDiscussion(req, res, { authorOnly: editingText });
      if (!d) return;
      const updates: Record<string, unknown> = {};
      if (editingText) {
        if (!req.body.text.trim()) {
          res.status(400).json({ message: "Text is required" });
          return;
        }
        updates.text = req.body.text.trim();
      }
      if (req.body.resolved !== undefined && !d.parent) updates.resolved = !!req.body.resolved;
      res.json(await dao.updateDiscussion(d._id, updates));
    }),
  );
  app.delete(
    "/api/pazza/discussions/:did",
    handle(async (req, res) => {
      const { d } = await loadDiscussion(req, res, { authorOnly: true });
      if (!d) return;
      await dao.deleteDiscussion(d._id);
      res.sendStatus(200);
    }),
  );

  // ---------- class at a glance ----------
  app.get(
    "/api/courses/:cid/pazza/stats",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      const stats = await dao.statsForCourse(req.params.cid, user);
      const studentsEnrolled = (await courseMembers(req.params.cid)).filter(
        (u) => u.role === "STUDENT",
      ).length;
      res.json({ ...stats, studentsEnrolled });
    }),
  );

  // ---------- AI ----------
  app.post(
    "/api/pazza/posts/:pid/ai/draft-answer",
    handle(async (req, res) => {
      const { post, user } = await loadPost(req, res, req.params.pid);
      if (!post) return;
      const course = await coursesDao.findCourseById(post.course);
      const html = await draftAnswer({
        courseName: course ? `${course.number ?? ""} ${course.name}`.trim() : post.course,
        post,
        answers: await dao.findAnswersForPost(post._id),
        discussions: await dao.findDiscussionsForPost(post._id),
        asInstructor: isInstructor(user),
      });
      res.json({ html });
    }),
  );
  app.post(
    "/api/courses/:cid/pazza/ai/similar",
    handle(async (req, res) => {
      const user = await requireMember(req, res, req.params.cid);
      if (!user) return;
      const { summary = "", details = "" } = req.body;
      if (summary.trim().length < 8) {
        res.json([]);
        return;
      }
      const candidates = (await dao.findPostsForCourse(req.params.cid, user)).slice(0, 60);
      res.json(await findSimilarPosts({ summary, details, candidates }));
    }),
  );
}
