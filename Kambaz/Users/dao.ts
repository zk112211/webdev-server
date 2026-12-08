import { UserModel } from "../Database/models";

const withoutId = ({ _id, ...rest }) => rest;

export default function UsersDao() {
  const createUser = async (user) =>
    (await UserModel.create(withoutId(user))).toObject();
  const findAllUsers = () => UserModel.find().lean();
  const findUsersByIds = (ids) => UserModel.find({ _id: { $in: ids } }).lean();
  const findUserById = (userId) => UserModel.findById(userId).lean();
  const findUserByUsername = (username) => UserModel.findOne({ username }).lean();
  const findUserByCredentials = (username, password) =>
    UserModel.findOne({ username, password }).lean();
  const updateUser = (userId, user) =>
    UserModel.findByIdAndUpdate(userId, { $set: withoutId(user) }, {
      returnDocument: "after",
    }).lean();
  return {
    createUser,
    findAllUsers,
    findUsersByIds,
    findUserById,
    findUserByUsername,
    findUserByCredentials,
    updateUser,
  };
}
