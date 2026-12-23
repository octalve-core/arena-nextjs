import { ServiceError } from "../../lib/service-error";
import { configRepository } from "../../repositories/config.repository";
import {
	chargeAndRecord,
	commissionPercent,
	fetchCatalogue,
	type PurchaseContext,
	type PurchaseResult,
} from "../../services/purchase.service";

// Cable-TV business logic (ADR 0006). The money and the records are the shared purchase service's.

export interface CableInput {
	/** DSTV, GOTV, STARTIMES ... */
	type: string;
	smartCardNo: string;
	productsCode?: string;
	packagename?: string;
	/** only for cable companies without fixed packages (STARTIMES): the customer names the amount */
	amount?: number | string;
	pin?: string;
}

export async function purchaseCable(
	ctx: PurchaseContext,
	input: CableInput
): Promise<PurchaseResult & { price: number; hasPackage: boolean }> {
	const { type, smartCardNo, productsCode, packagename, amount } = input;
	const namesAmount = type?.toUpperCase() === "STARTIMES";

	if (!namesAmount) {
		const missing = [];
		if (!productsCode)
			missing.push({ msg: "Product code required", param: "productsCode" });
		if (!packagename)
			missing.push({ msg: "Package name required", param: "packagename" });
		if (missing.length > 0) throw new ServiceError(400, "", undefined, missing);
	} else {
		if (!amount) throw new ServiceError(400, "Amount is required", "amount");
		if (!(Number(amount) > 0))
			throw new ServiceError(
				400,
				"Invalid amount, kindly double check",
				"amount"
			);
	}

	const catalogue = await fetchCatalogue(
		"/api/v1/direct/cables-packages",
		ctx.authorization
	);
	const packages = catalogue?.[type?.toLowerCase()];
	const hasPackage = Array.isArray(packages);
	// STARTIMES alone has no fixed packages. For any other company the price is the catalogue's and never the
	// buyer's, so a type the catalogue does not list (a trailing space is enough) buys nothing.
	if (!hasPackage && !namesAmount)
		throw new ServiceError(400, "Cable Plan not found", "cables");
	let found: any;
	if (hasPackage) {
		found = packages.find(
			item => item?.name === packagename && item?.code === productsCode
		);
		if (!found) throw new ServiceError(400, "Cable Plan not found", "cables");
	}
	const price = Number(hasPackage ? found?.price : amount);

	const description = `${type} cable purchase of NGN ${price} ${
		hasPackage ? `of ${packagename}` : ""
	} for ${smartCardNo}`;
	const record = (resData: unknown) => ({
		transactionType: type,
		properties: {
			type,
			smartCardNo,
			amount: price,
			productsCode,
			packagename,
			resData,
		},
		description,
	});

	const result = await chargeAndRecord({
		ctx,
		pin: input.pin,
		amount: price,
		type: "cables",
		serialCode: "TN|C",
		provider: {
			path: "cables/buy",
			body: { type, smartCardNo, amount: price, productsCode, packagename },
		},
		succeeded: resBuy => record(resBuy?.data),
		refused: resErr => record(resErr),
		history: { usage: "cables", description: packagename },
		commission: {
			percent: commissionPercent(
				await configRepository.settings(),
				"cablesCommission"
			),
			usage: "cables",
			description: packagename,
		},
	});
	return { ...result, price, hasPackage };
}
