import { ModuleModel } from "../Database/models";

const withoutId = ({ _id, ...rest }) => rest;

export default function ModulesDao() {
  const findModulesForCourse = (courseId) => ModuleModel.find({ course: courseId }).lean();
  const createModule = async (module) =>
    (await ModuleModel.create(withoutId(module))).toObject();
  const deleteModule = (moduleId) => ModuleModel.deleteOne({ _id: moduleId });
  const updateModule = (moduleId, moduleUpdates) =>
    ModuleModel.findByIdAndUpdate(moduleId, { $set: withoutId(moduleUpdates) }, {
      returnDocument: "after",
    }).lean();
  return { findModulesForCourse, createModule, deleteModule, updateModule };
}
