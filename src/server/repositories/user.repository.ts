import UserModel from "../models/user.model";
import { inSession } from "../lib/transaction";

/** The fields a signed-in request needs about the person (never the password or tokens). */
const SESSION_FIELDS =
	"slug firstName lastName email isEmailVerified avatar privilege telephone status statusText";

export const userRepository = {
	findById: (id: unknown) => UserModel.findById(id),
	/** The person a signed-in request is for, with only the fields `req.user` carries. */
	findForSession: (id: unknown) =>
		UserModel.findById(id).select(`${SESSION_FIELDS} isAdmin`),
	/** The person who is trying to log in, found by e-mail, with only the fields the suspension check needs. */
	findForLogin: (email: string) =>
		UserModel.findOne({ email }).select(SESSION_FIELDS),
	findByEmail: (email: string) => UserModel.findOne({ email }),
	findByTelephone: (telephone: string) => UserModel.findOne({ telephone }),
	setPrivilege: (id: unknown, privilege: string) =>
		UserModel.findByIdAndUpdate(id, { privilege }, inSession({ new: true })),
	/** Everyone with a privilege ("agent", "user", "reseller", "topuser"), or everyone. */
	findByPrivilege: (privilege?: string) =>
		privilege ? UserModel.find({ privilege }) : UserModel.find(),
};
