import type { ApiRequest, ApiResponse } from "../../http/types";
import { Router } from "../../http/router";
import { UserAgentAuth, UserAuth } from "../../middleware/auth";
import SettingsModel from "../../models/settings.model";

const router = new Router();

router
	.route("/")
	.get(UserAuth, async (req: ApiRequest, res: ApiResponse) => {
		try {
			let settings = await SettingsModel.find();

			var newSet;
			if (settings?.length === 0) {
				var newSet = new SettingsModel({
					electricityCommission: 0.5,
					cablesCommission: 0.5,
					mobile9Commission: 3.0,
					airtelCommission: 2.0,
					gloCommission: 3.0,
					mtnCommission: 2.0,
					minimumDeposit: 3000,
				});
				await newSet.save();
			} else {
				newSet = settings[0];
			}

			res.json({ data: settings[0] });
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
				electricityCommission,
				cablesCommission,
				mobile9Commission,
				airtelCommission,
				gloCommission,
				mtnCommission,
				minimumDeposit,
				educationCommission,
				airtimeToCashCommission,
				mobile9CardCommission,
				airtelCardCommission,
				gloCardCommission,
				mtnCardCommission,
			} = req.body;

			let settings = await SettingsModel.find();
			var newSet;
			if (settings?.length === 0) {
				var newSet = new SettingsModel({
					electricityCommission: 0.5,
					cablesCommission: 0.5,
					mobile9Commission: 3.0,
					airtelCommission: 2.0,
					gloCommission: 3.0,
					mtnCommission: 2.0,
					minimumDeposit: 3000,
				});
				await newSet.save();
			} else {
				newSet = settings[0];
			}

			await SettingsModel.findOneAndUpdate(
				{ _id: newSet?._id },
				{
					electricityCommission: electricityCommission
						? electricityCommission
						: newSet?.electricityCommission,
					educationCommission: educationCommission
						? educationCommission
						: newSet?.educationCommission,
					airtimeToCashCommission: airtimeToCashCommission
						? airtimeToCashCommission
						: newSet?.airtimeToCashCommission,
					cablesCommission: cablesCommission
						? cablesCommission
						: newSet?.cablesCommission,
					mobile9Commission: mobile9Commission
						? mobile9Commission
						: newSet?.mobile9Commission,
					airtelCommission: airtelCommission
						? airtelCommission
						: newSet?.airtelCommission,
					gloCommission: gloCommission ? gloCommission : newSet?.gloCommission,
					mtnCommission: mtnCommission ? mtnCommission : newSet?.mtnCommission,
					minimumDeposit: minimumDeposit
						? minimumDeposit
						: newSet?.minimumDeposit,
					mobile9CardCommission: mobile9CardCommission
						? mobile9CardCommission
						: newSet?.mobile9CardCommission,
					airtelCardCommission: airtelCardCommission
						? airtelCardCommission
						: newSet?.airtelCardCommission,
					gloCardCommission: gloCardCommission
						? gloCardCommission
						: newSet?.gloCardCommission,
					mtnCardCommission: mtnCardCommission
						? mtnCardCommission
						: newSet?.mtnCardCommission,
				},
				{ new: true }
			);

			let newSettings = await SettingsModel.findOne({ _id: newSet?._id });

			res.json({
				msg: `Settings updated`,
				data: newSettings,
			});
		} catch (error) {
			console.log(error.message);
			return res.status(500).json({
				error: [{ msg: `Server Error: ${error.message}`, param: "server" }],
			});
		}
	});

export default router;
