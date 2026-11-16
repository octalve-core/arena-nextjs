export interface TransferForm {
	type?: string;
	user?: string;
	amount?: string | number;
	pin?: string;
}

/**
 * What stops a wallet-to-wallet transfer from being sent, as the message to show, or null when it can go. The
 * server refuses a transfer without the transaction PIN once the sender has set one, and the form had no PIN
 * field, so anyone who set a PIN could not transfer at all.
 */
export const transferProblem = (
	form: TransferForm,
	senderHasPin: boolean
): { msg: string; param: string } | null => {
	if (!form?.user?.trim())
		return { msg: "Enter who the transfer is for", param: "user" };
	if (!(Number(form?.amount) > 0))
		return {
			msg: "Amount cannot be less than or equal to NGN 0",
			param: "amount",
		};
	if (senderHasPin && !/^\d{4}$/.test(form?.pin ?? ""))
		return { msg: "Enter your 4 digit transaction pin", param: "wallet_pin" };
	return null;
};
