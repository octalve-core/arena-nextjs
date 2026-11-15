/**
 * Seeds a LOCAL database with two verified accounts for development and the
 * authenticated e2e walkthrough:
 *   user : walkthrough.user@example.test   (portal)
 *   agent: walkthrough.agent@example.test  (agent/admin views)
 * Both use the password in DEV_PASSWORD below. Refuses to touch non-local databases.
 *
 *   MONGO_URL=mongodb://127.0.0.1:27018/data-arena pnpm seed
 */
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import UserModel from "@/server/models/user.model";

export const DEV_PASSWORD = "Walkthrough#2026";

const url = process.env.MONGO_URL ?? "mongodb://127.0.0.1:27018/data-arena";
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
	console.error(`Refusing to seed non-local database host "${host}".`);
	process.exit(1);
}

const accounts = [
	{
		privilege: "user",
		firstName: "Walkthrough",
		lastName: "User",
		email: "walkthrough.user@example.test",
		telephone: "08000000001",
		bvn: "22200000001",
	},
	{
		privilege: "agent",
		firstName: "Walkthrough",
		lastName: "Agent",
		email: "walkthrough.agent@example.test",
		telephone: "08000000002",
		bvn: "22200000002",
	},
];

async function main() {
	await mongoose.connect(url);
	const password = await bcrypt.hash(DEV_PASSWORD, 10);

	for (const account of accounts) {
		const existing = await UserModel.findOne({ email: account.email });
		if (existing) {
			await UserModel.updateOne({ _id: existing._id }, { password });
			console.log(`updated  ${account.privilege.padEnd(5)} ${account.email}`);
			continue;
		}
		await UserModel.create({
			...account,
			password,
			isEmailVerified: true,
			status: true,
			statusText: "active",
		});
		console.log(`created  ${account.privilege.padEnd(5)} ${account.email}`);
	}
	await mongoose.disconnect();
}

main().catch(error => {
	console.error(error);
	process.exit(1);
});
