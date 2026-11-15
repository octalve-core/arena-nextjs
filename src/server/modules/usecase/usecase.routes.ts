import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";
import { ErrorResponse } from "../../lib/api-helpers";
import UseCaseModel from "../../models/use-case.model";

const router = new Router();

router
	.route("/")
	.get(UserAuth, async (req: ApiRequest, res: ApiResponse) => {
		try {
			let usecase = await UseCaseModel.find();

			var newUseCase;
			if (usecase?.length === 0) {
				var newUseCase = new UseCaseModel({
					airtimeToCashMax: 5000,
				});
				await newUseCase.save();
			} else {
				newUseCase = usecase[0];
			}

			res.json({ data: usecase[0] });
		} catch (error) {
			console.log(error.message);
			return res.status(500).json({
				error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
			});
		}
	})
	.post(UserAuth, UserAgentAuth, async (req: ApiRequest, res: ApiResponse) => {
		try {
			let {
				otpRegistration,
				registration,
				transferFund,
				fundWallet,
				airtime,
				electricity,
				cables,
				data,
				airtimeToCash,
				airtimeToCashMini,
				airtimeToCashMax,
				cardFundingMini,
				cardFundingMax,
				airtimeMini,
				airtimeMax,
				education,
				autoFund,
				resellerUpgrade,
				resellerUpgradeFee,
				topuserUpgrade,
				topuserUpgradeFee,
				fundWalletPaystack,
				fundWalletFlutterwave,
				fundWalletMonnify,
				fundWalletMonnifyCard,
				fundWalletCebiz,
				mtnSme,
				mtnSme2,
				mtnDg,
				mtnCg,
				airtelDg,
				airtelCg,
				airtelSme,
				gloNormal,
				gloCg,
				gloDg,
				gloSme,
				mobile9Normal,
				mobile9CG,
				mobile9DG,
				mobile9Sme,
				referralBonus,
				referralBonusType,
				referralBonusFixed,
				referralBonusValue,
				referralBonusLimit,
				referralCommission,
			} = req.body;

			let usecase = await UseCaseModel.find();
			var newUseCase;
			if (usecase?.length === 0) {
				var newUseCase = new UseCaseModel({
					airtimeToCashMax: 5000,
				});
				await newUseCase.save();
			} else {
				newUseCase = usecase[0];
			}
			let valueArr = ["disable", "enable"],
				caseStudy = "";
			if (referralBonus) {
				caseStudy = "Referral bonus";
				if (!valueArr?.includes(referralBonus))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "referralBonus",
							suggestions: valueArr,
						},
					]);
			}
			if (referralBonusFixed) {
				caseStudy = "Referral bonus";
				let valueArr = ["fixed", "percentage"];
				if (!valueArr?.includes(referralBonusFixed))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "referralBonusFixed",
							suggestions: valueArr,
						},
					]);
			}
			if (referralBonusType) {
				caseStudy = "Referral bonus type";
				let valueArr = ["wallet", "transaction"];
				if (!valueArr?.includes(referralBonusType))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "referralBonusType",
							suggestions: valueArr,
						},
					]);
			}
			if (referralBonusValue) {
				caseStudy = "Referral bonus value";
				if (Number(referralBonusValue) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"referralBonusValue"
					);
			}
			if (referralBonusLimit) {
				caseStudy = "Referral bonus limit";
				if (Number(referralBonusLimit) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"referralBonusLimit"
					);
			}
			if (referralCommission) {
				caseStudy = "Referral upgrade percentage";
				if (Number(referralCommission) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"referralCommission"
					);
			}
			if (mtnSme) {
				caseStudy = "MTN SME option";
				if (!valueArr?.includes(mtnSme))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mtnSme",
							suggestions: valueArr,
						},
					]);
			}
			if (mtnSme2) {
				caseStudy = "MTN SME 2 option";
				if (!valueArr?.includes(mtnSme2))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mtnSme2",
							suggestions: valueArr,
						},
					]);
			}
			if (mtnDg) {
				caseStudy = "MTN DG option";
				if (!valueArr?.includes(mtnDg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mtnDg",
							suggestions: valueArr,
						},
					]);
			}
			if (mtnCg) {
				caseStudy = "MTN CG option";
				if (!valueArr?.includes(mtnCg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mtnCg",
							suggestions: valueArr,
						},
					]);
			}
			if (airtelCg) {
				caseStudy = "AIRTEL CG option";
				if (!valueArr?.includes(airtelCg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "airtelCg",
							suggestions: valueArr,
						},
					]);
			}
			if (airtelDg) {
				caseStudy = "AIRTEL DG option";
				if (!valueArr?.includes(airtelDg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "airtelDg",
							suggestions: valueArr,
						},
					]);
			}
			if (airtelSme) {
				caseStudy = "AIRTEL SME option";
				if (!valueArr?.includes(airtelSme))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "airtelSme",
							suggestions: valueArr,
						},
					]);
			}
			if (gloCg) {
				caseStudy = "GLO CG option";
				if (!valueArr?.includes(gloCg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "gloCg",
							suggestions: valueArr,
						},
					]);
			}
			if (gloDg) {
				caseStudy = "GLO DG option";
				if (!valueArr?.includes(gloDg))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "gloDg",
							suggestions: valueArr,
						},
					]);
			}
			if (gloSme) {
				caseStudy = "GLO SME option";
				if (!valueArr?.includes(gloSme))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "gloSme",
							suggestions: valueArr,
						},
					]);
			}
			if (gloNormal) {
				caseStudy = "GLO Normal Data option";
				if (!valueArr?.includes(gloNormal))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "gloNormal",
							suggestions: valueArr,
						},
					]);
			}
			if (mobile9Normal) {
				caseStudy = "9MOBILE Normal Data option";
				if (!valueArr?.includes(mobile9Normal))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mobile9Normal",
							suggestions: valueArr,
						},
					]);
			}
			if (mobile9CG) {
				caseStudy = "9MOBILE CG Data option";
				if (!valueArr?.includes(mobile9CG))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mobile9CG",
							suggestions: valueArr,
						},
					]);
			}
			if (mobile9DG) {
				caseStudy = "9MOBILE DG Data option";
				if (!valueArr?.includes(mobile9DG))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mobile9DG",
							suggestions: valueArr,
						},
					]);
			}
			if (mobile9Sme) {
				caseStudy = "9MOBILE SME Data option";
				if (!valueArr?.includes(mobile9Sme))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "mobile9Sme",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWalletPaystack) {
				caseStudy = "Paystack card option";
				if (!valueArr?.includes(fundWalletPaystack))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWalletPaystack",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWalletMonnify) {
				caseStudy = "Monnify visibility option";
				if (!valueArr?.includes(fundWalletMonnify))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWalletMonnify",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWalletMonnifyCard) {
				caseStudy = "Monnify card option";
				if (!valueArr?.includes(fundWalletMonnifyCard))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWalletMonnifyCard",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWalletCebiz) {
				caseStudy = "Cebiz visibility option";
				if (!valueArr?.includes(fundWalletCebiz))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWalletCebiz",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWalletFlutterwave) {
				caseStudy = "Flutterwave card option";
				if (!valueArr?.includes(fundWalletFlutterwave))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWalletFlutterwave",
							suggestions: valueArr,
						},
					]);
			}
			if (otpRegistration) {
				caseStudy = "OTP registration";
				if (!valueArr?.includes(otpRegistration))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "otpRegistration",
							suggestions: valueArr,
						},
					]);
			}
			if (registration) {
				caseStudy = "Registration";
				if (!valueArr?.includes(registration))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "registration",
							suggestions: valueArr,
						},
					]);
			}
			if (transferFund) {
				caseStudy = "wallet-to-wallet";
				if (!valueArr?.includes(transferFund))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "transferFund",
							suggestions: valueArr,
						},
					]);
			}
			if (fundWallet) {
				caseStudy = "Card funding";
				if (!valueArr?.includes(fundWallet))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "fundWallet",
							suggestions: valueArr,
						},
					]);
			}
			if (airtimeToCash) {
				caseStudy = "Airtime to cash";
				if (!valueArr?.includes(airtimeToCash))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "airtimeToCash",
							suggestions: valueArr,
						},
					]);
			}
			if (airtime) {
				caseStudy = "Airtime";
				if (!valueArr?.includes(airtime))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "airtime",
							suggestions: valueArr,
						},
					]);
			}
			if (education) {
				caseStudy = "Education";
				if (!valueArr?.includes(education))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "education",
							suggestions: valueArr,
						},
					]);
			}
			if (data) {
				caseStudy = "Data";
				if (!valueArr?.includes(data))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "data",
							suggestions: valueArr,
						},
					]);
			}
			if (cables) {
				caseStudy = "Cables";
				if (!valueArr?.includes(cables))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "cables",
							suggestions: valueArr,
						},
					]);
			}
			if (electricity) {
				caseStudy = "Electricity";
				if (!valueArr?.includes(electricity))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "electricity",
							suggestions: valueArr,
						},
					]);
			}
			if (autoFund) {
				caseStudy = "Automatic wallet funding";
				if (!valueArr?.includes(autoFund))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "autoFund",
							suggestions: valueArr,
						},
					]);
			}
			if (resellerUpgrade) {
				caseStudy = "Reseller upgrade";
				if (!valueArr?.includes(resellerUpgrade))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "resellerUpgrade",
							suggestions: valueArr,
						},
					]);
			}
			if (topuserUpgrade) {
				caseStudy = "Topuser upgrade";
				if (!valueArr?.includes(topuserUpgrade))
					return ErrorResponse(res, 400, null, null, [
						{
							msg: "Request type not valid",
							param: "topuserUpgrade",
							suggestions: valueArr,
						},
					]);
			}
			if (airtimeToCashMini) {
				caseStudy = "Minimum airtime to cash";
				if (Number(airtimeToCashMini) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"airtimeToCashMini"
					);
			}
			if (airtimeToCashMax) {
				caseStudy = "Maximum airtime to cash";
				if (Number(airtimeToCashMax) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"airtimeToCashMax"
					);
			}
			if (airtimeMini) {
				caseStudy = "Minimum airtime purchase";
				if (Number(airtimeMini) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"airtimeMini"
					);
			}
			if (airtimeMax) {
				caseStudy = "Maximum airtime purchase";
				if (Number(airtimeMax) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"airtimeMax"
					);
			}
			if (cardFundingMini) {
				caseStudy = "Minimum card funding amount";
				if (Number(cardFundingMini) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"cardFundingMini"
					);
			}
			if (cardFundingMax) {
				caseStudy = "Maximum card funding amount";
				if (Number(cardFundingMax) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"cardFundingMax"
					);
			}
			if (resellerUpgradeFee) {
				caseStudy = "Reseller upgrade fee";
				if (Number(resellerUpgradeFee) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"resellerUpgradeFee"
					);
			}
			if (topuserUpgradeFee) {
				caseStudy = "Topuser upgrade fee";
				if (Number(topuserUpgradeFee) < 0)
					return ErrorResponse(
						res,
						400,
						"Invalid amount, kindly double check",
						"topuserUpgradeFee"
					);
			}

			await UseCaseModel.findOneAndUpdate(
				{ _id: newUseCase?._id },
				{
					otpRegistration: otpRegistration
						? otpRegistration
						: newUseCase?.otpRegistration,
					registration: registration ? registration : newUseCase?.registration,
					transferFund: transferFund ? transferFund : newUseCase?.transferFund,
					fundWallet: fundWallet ? fundWallet : newUseCase?.fundWallet,
					airtimeToCash: airtimeToCash
						? airtimeToCash
						: newUseCase?.airtimeToCash,
					airtimeToCashMax: airtimeToCashMax
						? airtimeToCashMax
						: newUseCase?.airtimeToCashMax,
					airtimeToCashMini: airtimeToCashMini
						? airtimeToCashMini
						: newUseCase?.airtimeToCashMini,
					airtimeMax: airtimeMax ? airtimeMax : newUseCase?.airtimeMax,
					airtimeMini: airtimeMini ? airtimeMini : newUseCase?.airtimeMini,
					cardFundingMax: cardFundingMax
						? cardFundingMax
						: newUseCase?.cardFundingMax,
					cardFundingMini: cardFundingMini
						? cardFundingMini
						: newUseCase?.cardFundingMini,
					airtime: airtime ? airtime : newUseCase?.airtime,
					data: data ? data : newUseCase?.data,
					cables: cables ? cables : newUseCase?.cables,
					electricity: electricity ? electricity : newUseCase?.electricity,
					education: education ? education : newUseCase?.education,
					autoFund: autoFund ? autoFund : newUseCase?.autoFund,
					resellerUpgrade: resellerUpgrade
						? resellerUpgrade
						: newUseCase?.resellerUpgrade,
					resellerUpgradeFee: resellerUpgradeFee
						? resellerUpgradeFee
						: newUseCase?.resellerUpgradeFee,
					topuserUpgrade: topuserUpgrade
						? topuserUpgrade
						: newUseCase?.topuserUpgrade,
					topuserUpgradeFee: topuserUpgradeFee
						? topuserUpgradeFee
						: newUseCase?.topuserUpgradeFee,
					fundWalletPaystack: fundWalletPaystack
						? fundWalletPaystack
						: newUseCase?.fundWalletPaystack,
					fundWalletFlutterwave: fundWalletFlutterwave
						? fundWalletFlutterwave
						: newUseCase?.fundWalletFlutterwave,
					fundWalletMonnify: fundWalletMonnify
						? fundWalletMonnify
						: newUseCase?.fundWalletMonnify,
					fundWalletMonnifyCard: fundWalletMonnifyCard
						? fundWalletMonnifyCard
						: newUseCase?.fundWalletMonnifyCard,
					fundWalletCebiz: fundWalletCebiz
						? fundWalletCebiz
						: newUseCase?.fundWalletCebiz,
					mtnSme: mtnSme ? mtnSme : newUseCase?.mtnSme,
					mtnSme2: mtnSme2 ? mtnSme2 : newUseCase?.mtnSme2,
					mtnDg: mtnDg ? mtnDg : newUseCase?.mtnDg,
					mtnCg: mtnCg ? mtnCg : newUseCase?.mtnCg,
					airtelCg: airtelCg ? airtelCg : newUseCase?.airtelCg,
					airtelDg: airtelDg ? airtelDg : newUseCase?.airtelDg,
					airtelSme: airtelSme ? airtelSme : newUseCase?.airtelSme,
					gloCg: gloCg ? gloCg : newUseCase?.gloCg,
					gloDg: gloDg ? gloDg : newUseCase?.gloDg,
					gloSme: gloSme ? gloSme : newUseCase?.gloSme,
					gloNormal: gloNormal ? gloNormal : newUseCase?.gloNormal,
					mobile9Normal: mobile9Normal
						? mobile9Normal
						: newUseCase?.mobile9Normal,
					mobile9CG: mobile9CG ? mobile9CG : newUseCase?.mobile9CG,
					mobile9DG: mobile9DG ? mobile9DG : newUseCase?.mobile9DG,
					mobile9Sme: mobile9Sme ? mobile9Sme : newUseCase?.mobile9Sme,
					referralBonus: referralBonus
						? referralBonus
						: newUseCase?.referralBonus,
					referralBonusLimit: referralBonusLimit
						? referralBonusLimit
						: newUseCase?.referralBonusLimit,
					referralBonusValue: referralBonusValue
						? referralBonusValue
						: newUseCase?.referralBonusValue,
					referralBonusFixed: referralBonusFixed
						? referralBonusFixed
						: newUseCase?.referralBonusFixed,
					referralBonusType: referralBonusType
						? referralBonusType
						: newUseCase?.referralBonusType,
					referralCommission: referralCommission
						? referralCommission
						: newUseCase?.referralCommission,
				},
				{ new: true }
			);

			let newUsecase = await UseCaseModel.findOne({ _id: newUseCase?._id });

			res.json({
				msg: `Usecase ${caseStudy ? caseStudy : ""} updated`,
				data: newUsecase,
			});
		} catch (error) {
			console.log(error.message);
			return res.status(500).json({
				error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
			});
		}
	});

export default router;
