import UserModel from "../models/user.model";
import { inSession } from "../lib/transaction";

/** The fields a signed-in request needs about the person (never the password or tokens). */
const SESSION_FIELDS =
	"slug firstName lastName email isEmailVerified avatar privilege telephone status statusText";

/** What the person's own profile shows (never the password or tokens). */
const PROFILE_FIELDS =
	"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio";

export const userRepository = {
	/** The person signing in, by telephone or e-mail (any letter case), with everything the password check needs. */
	findForSignIn: (identifier: string) =>
		UserModel.findOne(
			{
				$or: [{ telephone: identifier }, { email: identifier?.toLowerCase() }],
			},
			null,
			inSession()
		),
	/** Notes that the person was just seen. */
	touchLastVisited: (id: unknown) =>
		UserModel.findOneAndUpdate(
			{ _id: id },
			{ lastVisited: Date.now() },
			inSession()
		),
	/** The person's profile with their avatar; `extended` adds the referral code and the administrator flag. */
	findProfile: (id: unknown, extended = false) =>
		UserModel.findById(id, null, inSession())
			.select(
				extended ? `${PROFILE_FIELDS} referralCode isAdmin` : PROFILE_FIELDS
			)
			.populate({
				path: "avatar",
				select: "url format type",
				strictPopulate: false,
			}),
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
