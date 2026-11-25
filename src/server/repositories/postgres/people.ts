/**
 * A person as a list shows them next to a record (`populate("user", "firstName lastName email telephone")` in the
 * MongoDB repositories): named fields only, so a password hash, a code or a BVN cannot be in it, whatever the
 * person's row holds. `avatar` is the picture, as Mongoose's autopopulate gave it; `wallet` is the wallet id.
 */
export interface PersonFields {
	avatar?: boolean;
	wallet?: boolean;
	/** `false` leaves the telephone number out (one list shows names and e-mail only). */
	telephone?: boolean;
}

/** What a query selects to build `person()`. */
export const personSelect = (fields: PersonFields = {}) => ({
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	...(fields.telephone === false ? {} : { telephone: true }),
	...(fields.avatar
		? { avatar: { select: { id: true, url: true, type: true, format: true } } }
		: {}),
	...(fields.wallet
		? { wallet: { select: { id: true, wallet_id: true } } }
		: {}),
});

export const person = (row: any, fields: PersonFields = {}) => {
	if (!row) return null;
	return {
		_id: row.id,
		id: row.id,
		firstName: row.firstName,
		lastName: row.lastName,
		email: row.email,
		...(fields.telephone === false ? {} : { telephone: row.telephone }),
		...(fields.avatar && row.avatar
			? {
					avatar: {
						_id: row.avatar.id,
						url: row.avatar.url,
						type: row.avatar.type,
						format: row.avatar.format,
					},
				}
			: {}),
		...(fields.wallet
			? {
					wallet: row.wallet
						? { _id: row.wallet.id, wallet_id: row.wallet.wallet_id }
						: null,
				}
			: {}),
	};
};
