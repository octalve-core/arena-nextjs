import { beforeEach, describe, expect, it, vi } from "vitest";

/** Opening a wallet at registration, activation and by the agent: the ID comes from the telephone number. */
const s = vi.hoisted(() => ({ wallets: [] as any[], failSave: false }));

vi.mock("@/server/models/wallet.model", () => ({
	default: Object.assign(
		class {
			_id: string;
			constructor(d: any) {
				Object.assign(this, d);
				this._id = `w${s.wallets.length + 1}`;
			}
			save() {
				if (s.failSave) return Promise.reject(new Error("wallet save failed"));
				s.wallets.push(this);
				return Promise.resolve(this);
			}
		},
		{
			findOne: async (q: any) =>
				s.wallets.find(w => String(w.wallet_id) === String(q.wallet_id)) ??
				null,
		}
	),
}));

import { openWallet } from "@/server/modules/wallet/wallet.service";

beforeEach(() => {
	s.wallets = [];
	s.failSave = false;
});

describe("openWallet", () => {
	it("uses the last ten digits of the telephone number as the wallet ID", async () => {
		const w = await openWallet("u1", "08098765432");
		expect(w).toMatchObject({ user: "u1", wallet_id: "8098765432" });
		expect(s.wallets).toHaveLength(1);
	});

	it("uses ten random digits when the telephone is taken, and when there is none", async () => {
		await openWallet("u1", "08098765432");
		const second = await openWallet("u2", "08098765432");
		expect(second.wallet_id).toMatch(/^\d{10}$/);
		expect(second.wallet_id).not.toBe("8098765432");
		const third = await openWallet("u3");
		expect(third.wallet_id).toMatch(/^\d{10}$/);
		expect(new Set(s.wallets.map(w => w.wallet_id)).size).toBe(3);
	});

	it("leaves nothing behind when the wallet cannot be saved", async () => {
		s.failSave = true;
		await expect(openWallet("u1", "08098765432")).rejects.toThrow(
			"wallet save failed"
		);
		expect(s.wallets).toHaveLength(0);
	});
});
