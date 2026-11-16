import UserModel from "../models/user.model";
import { inSession } from "../lib/transaction";

export const userRepository = {
	findById: (id: unknown) => UserModel.findById(id),
	findByEmail: (email: string) => UserModel.findOne({ email }),
	findByTelephone: (telephone: string) => UserModel.findOne({ telephone }),
	setPrivilege: (id: unknown, privilege: string) =>
		UserModel.findByIdAndUpdate(id, { privilege }, inSession({ new: true })),
	/** Everyone with a privilege ("agent", "user", "reseller", "topuser"), or everyone. */
	findByPrivilege: (privilege?: string) =>
		privilege ? UserModel.find({ privilege }) : UserModel.find(),
};
