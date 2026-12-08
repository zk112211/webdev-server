import { AssignmentModel } from "../Database/models";

const withoutId = ({ _id, ...rest }) => rest;

export default function AssignmentsDao() {
  const findAssignmentsForCourse = (courseId) =>
    AssignmentModel.find({ course: courseId }).lean();
  const createAssignment = async (assignment) =>
    (await AssignmentModel.create(withoutId(assignment))).toObject();
  const updateAssignment = (assignmentId, assignmentUpdates) =>
    AssignmentModel.findByIdAndUpdate(
      assignmentId,
      { $set: withoutId(assignmentUpdates) },
      { returnDocument: "after" },
    ).lean();
  const deleteAssignment = (assignmentId) =>
    AssignmentModel.deleteOne({ _id: assignmentId });
  return {
    findAssignmentsForCourse,
    createAssignment,
    updateAssignment,
    deleteAssignment,
  };
}
