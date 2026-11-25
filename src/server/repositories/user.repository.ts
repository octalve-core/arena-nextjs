import UserModel from "../models/user.model";
import WalletModel from "../models/wallet.model";
import { byStore } from "../lib/data-store";
import { inSession } from "../lib/transaction";
import { paged } from "./paging";
import { postgresUserRepository } from "./postgres/user";

/** The fields a signed-in request needs about the person (never the password or tokens). */
const SESSION_FIELDS =
	"slug firstName lastName email isEmailVerified avatar privilege telephone status statusText";

/** What the person's own profile shows (never the password or tokens). */
const PROFILE_FIELDS =
	"firstName active lastName email avatar slug telephone privilege isEmailVerified lastVisited gender bio";

/** Everyone except agents, narrowed by a word found in the name, e-mail or telephone number (any letter case). */
const customersMatching = (search?: unknown) => ({
	privilege: { $nin: ["agent"] },
	...(search
		? {
				$or: [
					{ firstName: { $regex: search, $options: "i" } },
					{ lastName: { $regex: search, $options: "i" } },
					{ email: { $regex: search, $options: "i" } },
					{ telephone: { $regex: search, $options: "i" } },
				],
			}
		: {}),
});

/**
 * A lookup value that is not a non-empty string is not a lookup: it finds nobody. A value read from a request body
 * can be an object (`{"$ne": ""}`), and Mongoose passes an object in a filter on as a query operator, which
 * matches "anyone" (ISS-0056). An empty string would match every person with no code at all.
 */
const text = (value: unknown): string | null =>
	typeof value === "string" && value.length > 0 ? value : null;

/** What the user repository does, whichever database answers (tests/contracts/user-repository.contract.ts). */
export interface UserRepository {
	pageOfCustomers(
		search: unknown,
		requestQuery: Record<string, unknown> | undefined
	): PromiseLike<{ data: any[]; total: number }>;
	allCustomers(search: unknown): PromiseLike<any[]>;
	withWallets(): PromiseLike<any[]>;
	idsMatching(search: unknown): PromiseLike<any[]>;
	setContact(
		id: unknown,
		patch: { telephone?: string; email?: string }
	): PromiseLike<any>;
	findForSignIn(identifier: string): PromiseLike<any>;
	touchLastVisited(id: unknown): PromiseLike<any>;
	findProfile(id: unknown, extended?: boolean): PromiseLike<any>;
	findById(id: unknown): PromiseLike<any>;
	findForSession(id: unknown): PromiseLike<any>;
	findForLogin(email: string): PromiseLike<any>;
	findByEmail(email: string): PromiseLike<any>;
	findAgent(): PromiseLike<any>;
	findByTelephone(telephone: string): PromiseLike<any>;
	findByBvn(bvn: string): PromiseLike<any>;
	findByBvnExcept(bvn: string, id: unknown): PromiseLike<any>;
	findByToken(token: string): PromiseLike<any>;
	findAwaitingActivation(token: string): PromiseLike<any>;
	findAwaitingReset(token: string): PromiseLike<any>;
	findByReferralCode(referralCode: string): PromiseLike<any>;
	findAdminsExcept(excludedEmails: string[]): PromiseLike<any[]>;
	create(data: object): PromiseLike<any>;
	remove(id: unknown): PromiseLike<any>;
	setWallet(id: unknown, walletId: unknown): PromiseLike<any>;
	setBvn(id: unknown, bvn: string): PromiseLike<any>;
	activate(id: unknown, password: string): PromiseLike<any>;
	revertToPending(
		id: unknown,
		before: { token?: string; password?: string }
	): PromiseLike<any>;
	setToken(id: unknown, token: string): PromiseLike<any>;
	setPassword(id: unknown, password: string): PromiseLike<any>;
	setAvatar(id: unknown, contentId: unknown): PromiseLike<any>;
	updateProfile(id: unknown, patch: object): PromiseLike<any>;
	setStatus(id: unknown, active: boolean): PromiseLike<any>;
	findForAdmin(id: unknown): PromiseLike<any>;
	startReset(id: unknown, token: string): PromiseLike<any>;
	finishReset(id: unknown, password: string): PromiseLike<any>;
	setPrivilege(id: unknown, privilege: string): PromiseLike<any>;
	hasAgent(): PromiseLike<boolean>;
	findByPrivilege(privilege?: string): PromiseLike<any[]>;
}

const mongoUserRepository: UserRepository = {
	/** One page of customers for an administrator (no password or code, with wallets) and how many match in all. */
	pageOfCustomers: async (
		search: unknown,
		requestQuery: Record<string, unknown> | undefined
	) => {
		const find = customersMatching(search);
		const data = await paged(UserModel.find(find), requestQuery, "-createdAt")
			.select("-password -token -bvn")
			.populate("wallet");
		return { data, total: await UserModel.countDocuments(find) };
	},
	/** Every customer for an administrator, newest first (no password or code, with wallets). */
	allCustomers: (search: unknown) =>
		UserModel.find(customersMatching(search))
			.select("-password -token -bvn")
			.populate("wallet")
			.sort("-createdAt"),
	/** Everyone who holds money in the system: all but the agent and the super administrator, with their wallets. */
	withWallets: () =>
		UserModel.find({ privilege: { $nin: ["agent", "superadmin"] } }).populate(
			"wallet"
		),
	/** The ids of everyone whose name, e-mail or telephone number contains `search` (any letter case). */
	idsMatching: async (search: unknown) =>
		(
			await UserModel.find({
				$or: [
					{ firstName: { $regex: search, $options: "i" } },
					{ lastName: { $regex: search, $options: "i" } },
					{ email: { $regex: search, $options: "i" } },
					{ telephone: { $regex: search, $options: "i" } },
				],
			})
		).map((u: any) => u._id),
	setContact: (id: unknown, patch: { telephone?: string; email?: string }) =>
		UserModel.findByIdAndUpdate(id, patch),
	/** The person signing in, by telephone or e-mail (any letter case), with everything the password check needs. */
	findForSignIn: async (identifier: string) => {
		const id = text(identifier);
		if (!id) return null;
		return UserModel.findOne(
			{
				$or: [{ telephone: id }, { email: id?.toLowerCase() }],
			},
			null,
			inSession()
		);
	},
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
	findForLogin: async (email: string) =>
		text(email)
			? UserModel.findOne({ email: text(email) }).select(SESSION_FIELDS)
			: null,
	findByEmail: async (email: string) =>
		text(email) ? UserModel.findOne({ email: text(email) }) : null,
	/** The agent (the one person who runs the system). */
	findAgent: () => UserModel.findOne({ privilege: "agent" }),
	findByTelephone: async (telephone: string) =>
		text(telephone) ? UserModel.findOne({ telephone: text(telephone) }) : null,
	findByBvn: async (bvn: string) =>
		text(bvn) ? UserModel.findOne({ bvn: text(bvn) }) : null,
	/** Somebody other than `id` who has this BVN (saving your own again is not a conflict). */
	findByBvnExcept: async (bvn: string, id: unknown) =>
		text(bvn) ? UserModel.findOne({ bvn: text(bvn), _id: { $ne: id } }) : null,
	/** The person holding this one-time code (e-mail confirmation or password reset). */
	findByToken: async (token: string) =>
		text(token) ? UserModel.findOne({ token: text(token) }) : null,
	/** The person whose account is waiting for this e-mail code (a reset code, or a suspended account's, is not one). */
	findAwaitingActivation: async (token: string) =>
		text(token)
			? UserModel.findOne({ token: text(token), isEmailVerified: false })
			: null,
	/** The person who asked for a password reset and holds this code (an activation code is not one). */
	findAwaitingReset: async (token: string) =>
		text(token)
			? UserModel.findOne({ token: text(token), isToReset: true })
			: null,
	findByReferralCode: async (referralCode: string) =>
		text(referralCode)
			? UserModel.findOne({ referralCode: text(referralCode) })
			: null,
	/** Everyone marked as an administrator, except the given e-mail addresses. */
	findAdminsExcept: (excludedEmails: string[]) =>
		UserModel.find({ isAdmin: true, email: { $nin: excludedEmails } }),
	/** Saves a new person and returns the saved record. */
	create: async (data: object) => {
		const person = new UserModel(data);
		await person.save();
		return person;
	},
	/**
	 * Removes a person (a half-finished registration being undone) and the wallet that belongs to them: a wallet
	 * cannot outlive its owner. The failed-registration paths used to leave it behind.
	 */
	remove: async (id: unknown) => {
		await WalletModel.deleteOne({ user: id }, inSession());
		return UserModel.findByIdAndDelete(id);
	},
	setWallet: (id: unknown, walletId: unknown) =>
		UserModel.findByIdAndUpdate(id, { wallet: walletId }, { new: true }),
	setBvn: (id: unknown, bvn: string) =>
		UserModel.findByIdAndUpdate(id, { bvn }),
	/** The one-time code was right: the e-mail is verified and the account is active. */
	activate: (id: unknown, password: string) =>
		UserModel.findByIdAndUpdate(
			id,
			{
				isEmailVerified: true,
				token: "",
				status: true,
				statusText: "activated",
				password,
			},
			{ new: true }
		),
	/** Puts an account back to awaiting its e-mail code, as it was before `activate` (activation failed after it). */
	revertToPending: (
		id: unknown,
		before: { token?: string; password?: string }
	) =>
		UserModel.findByIdAndUpdate(
			id,
			{
				isEmailVerified: false,
				token: before.token,
				password: before.password,
				status: false,
				statusText: "pending",
			},
			{ new: true }
		),
	/** Replaces the e-mail code the person must enter (a new one was sent). */
	setToken: (id: unknown, token: string) =>
		UserModel.findOneAndUpdate({ _id: id }, { token }),
	setPassword: (id: unknown, password: string) =>
		UserModel.findOneAndUpdate({ _id: id }, { password }, { new: true }),
	setAvatar: (id: unknown, contentId: unknown) =>
		UserModel.findOneAndUpdate({ _id: id }, { avatar: contentId }),
	/** Changes the profile details the person may edit (what is in `patch` is written as given). */
	updateProfile: (id: unknown, patch: object) =>
		UserModel.findOneAndUpdate({ _id: id }, patch),
	/** Active or suspended, as an administrator sets it. */
	setStatus: (id: unknown, active: boolean) =>
		UserModel.findByIdAndUpdate(
			id,
			{ status: active, statusText: active ? "activated" : "suspended" },
			{ new: true }
		),
	/** The person as an administrator sees them: no password or code, with their wallet. */
	findForAdmin: (id: unknown) =>
		UserModel.findById(id).select("-password -token -bvn").populate("wallet"),
	/** A reset code was sent: the account waits for it. */
	startReset: (id: unknown, token: string) =>
		UserModel.findOneAndUpdate({ _id: id }, { token, isToReset: true }),
	/** The reset code was right: the new password is set and the code is used up. */
	finishReset: (id: unknown, password: string) =>
		UserModel.findOneAndUpdate(
			{ _id: id },
			{ password, isToReset: false, isThirdParty: false, token: "" },
			{ new: true }
		),
	setPrivilege: (id: unknown, privilege: string) =>
		UserModel.findByIdAndUpdate(id, { privilege }, inSession({ new: true })),
	/** Everyone with a privilege ("agent", "user", "reseller", "topuser"), or everyone. */
	/** Is there an agent yet? (First-run setup is needed until there is.) */
	hasAgent: async () => !!(await UserModel.exists({ privilege: "agent" })),
	findByPrivilege: (privilege?: string) =>
		privilege ? UserModel.find({ privilege }) : UserModel.find(),
};

export const userRepository: UserRepository = byStore({
	mongo: mongoUserRepository,
	postgres: postgresUserRepository,
});
