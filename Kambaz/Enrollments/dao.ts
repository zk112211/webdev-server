import { EnrollmentModel } from "../Database/models";

export default function EnrollmentsDao() {
  const findAllEnrollments = () => EnrollmentModel.find().lean();
  const findEnrollmentsForCourse = (courseId) =>
    EnrollmentModel.find({ course: courseId }).lean();
  const isEnrolled = async (userId, courseId) =>
    !!(await EnrollmentModel.exists({ user: userId, course: courseId }));
  // upsert so enrolling twice returns the existing enrollment
  const enrollUserInCourse = (userId, courseId) =>
    EnrollmentModel.findOneAndUpdate(
      { user: userId, course: courseId },
      { $setOnInsert: { user: userId, course: courseId } },
      { upsert: true, returnDocument: "after" },
    ).lean();
  const unenrollUserFromCourse = (userId, courseId) =>
    EnrollmentModel.deleteOne({ user: userId, course: courseId });
  return {
    findAllEnrollments,
    findEnrollmentsForCourse,
    isEnrolled,
    enrollUserInCourse,
    unenrollUserFromCourse,
  };
}
