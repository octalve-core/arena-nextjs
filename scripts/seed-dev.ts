/**
 * Seeds a LOCAL database with verified accounts for development and the
 * authenticated e2e walkthrough:
 *   user : walkthrough.user@example.test   (portal)
 *   agent: walkthrough.agent@example.test  (agent/admin views; the site's money is this account's)
 *   staff: walkthrough.admin@, .support@, .finance@ and .marketing@example.test
 * All use the password in DEV_PASSWORD below. Refuses to touch non-local databases.
 *
 *   DATABASE_URL=postgresql://arena:arena@127.0.0.1:5433/data_arena pnpm seed
 *
 * The people are PostgreSQL rows (ADR 0015), made through the user repository, so they are what the app makes.
 */
import bcrypt from "bcryptjs";
import { disconnectPrisma } from "@/server/lib/prisma";
import { userRepository } from "@/server/repositories/user.repository";

export const DEV_PASSWORD = "Walkthrough#2026";

const url =
	process.env.DATABASE_URL ??
	"postgresql://arena:arena@127.0.0.1:5433/data_arena";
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
	// a second administrator and one employee for each role (ADR 0017), for the staff screens
	...[
		[null, "Admin"],
		["support", "Support"],
		["finance", "Finance"],
		["marketing", "Marketing"],
	].map(([staffRole, lastName], i) => ({
		privilege: "agent",
		staffRole,
		firstName: "Walkthrough",
		lastName: lastName!,
		email: `walkthrough.${lastName!.toLowerCase()}@example.test`,
		telephone: `0800000000${i + 3}`,
		bvn: `2220000000${i + 3}`,
	})),
];

async function main() {
	const password = await bcrypt.hash(DEV_PASSWORD, 10);

	for (const account of accounts) {
		const existing = await userRepository.findByEmail(account.email);
		if (existing) {
			await userRepository.setPassword(existing._id, password);
			console.log(`updated  ${account.privilege.padEnd(5)} ${account.email}`);
			continue;
		}
		await userRepository.create({
			...account,
			password,
			isEmailVerified: true,
			status: true,
			statusText: "active",
		});
		console.log(`created  ${account.privilege.padEnd(5)} ${account.email}`);
	}
	await disconnectPrisma();
}

main().catch(error => {
	console.error(error);
	process.exit(1);
});
