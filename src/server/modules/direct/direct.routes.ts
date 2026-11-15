import { Router } from "../../http/router";
import {
	getAPICablesPackages,
	getAPICablesType,
	getAPIData,
	getAPIElectricity,
	getAPINetwork,
	getEducationTypes,
} from "./direct.controller";
import { UserAuth } from "../../middleware/auth";

let router = new Router();

router.get(
	"/cables-packages",
	UserAuth,

	getAPICablesPackages
);
router.get("/cables-types", UserAuth, getAPICablesType);
router.get("/data", UserAuth, getAPIData);
router.get("/electricity", UserAuth, getAPIElectricity);
router.get("/education", UserAuth, getEducationTypes);
router.get("/network", UserAuth, getAPINetwork);

export default router;
