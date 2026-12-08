import { CourseModel, EnrollmentModel } from "../Database/models";

const withoutId = ({ _id, ...rest }) => rest;

export default function CoursesDao() {
  const findAllCourses = () => CourseModel.find().lean();
  const findCourseById = (courseId) => CourseModel.findById(courseId).lean();
  async function findCoursesForEnrolledUser(userId) {
    const enrollments = await EnrollmentModel.find({ user: userId }).lean();
    return CourseModel.find({ _id: { $in: enrollments.map((e) => e.course) } }).lean();
  }
  const createCourse = async (course) =>
    (await CourseModel.create(withoutId(course))).toObject();
  async function deleteCourse(courseId) {
    await EnrollmentModel.deleteMany({ course: courseId });
    await CourseModel.deleteOne({ _id: courseId });
  }
  const updateCourse = (courseId, courseUpdates) =>
    CourseModel.findByIdAndUpdate(courseId, { $set: withoutId(courseUpdates) }, {
      returnDocument: "after",
    }).lean();
  return {
    findAllCourses,
    findCourseById,
    findCoursesForEnrolledUser,
    createCourse,
    deleteCourse,
    updateCourse,
  };
}
