import React, { Suspense, lazy, useEffect } from "react";
import { useContext } from "react";
import { useParams, useNavigate } from "@/client/lib/router";
import { ErrorPage } from "../components";
import { GlobalState } from "../store/Context";
import { Loader } from "../utils";
import { pageRegistry } from "./pageRegistry";

// Pages are code-split. The registry is generated from the folders on disk
// (npm run gen:pages), replacing the old webpack-only dynamic require().
const lazyCache = new Map<string, React.LazyExoticComponent<any>>();

const generatePage = (pageName: string, folder: string) => {
	const key = `${folder}/${pageName}`;
	const loader = pageRegistry[key];
	if (!loader) return <ErrorPage />;

	let Page = lazyCache.get(key);
	if (!Page) {
		Page = lazy(loader);
		lazyCache.set(key, Page);
	}
	return (
		<Suspense fallback={<Loader />}>
			<Page />
		</Suspense>
	);
};

const PageRender = () => {
	const { auth, errors, clearErrors, general } = useContext(GlobalState);
	const { page, id, step } = useParams(),
		navigate = useNavigate(),
		escapeUsers = ["agents", "upgrade"],
		escape = ["add"],
		escapeProducts = [
			"airtime",
			"data",
			"tv-subscriptions",
			"airtime_pin",
			"education",
			"electricity-bills",
		],
		escapeAdmin = ["admins", "employees", "billers"],
		escapeWallet = [
			"bonus",
			"manual",
			"referral",
			"bonus-data",
			"give-bonus",
			"commissions",
			"my-wallet",
			"provider",
			"manage-transactions",
			"find-transactions",
			"manage-wallet",
			"wallet-funding",
		],
		escapeControl = ["bills", "tv-subscriptions", "bonus", "manual"];

	// Public pages (guest/*, e.g. /forget-password, /about) must stay reachable
	// by direct URL. Legacy behaviour bounced every signed-out visit to "/" as
	// soon as the initial session check failed with a 401.
	const isPublicPage = !id && Boolean(pageRegistry[`guest/${page}`]);

	useEffect(() => {
		if (!auth?.isAuth) {
			if (errors?.errorText) {
				if (page !== "login" && page !== "register" && !isPublicPage) {
					navigate("/");
				}
				clearErrors();
			}
		}
		if (auth?.isAuth) {
			if (page === "login" || page === "register") {
				navigate("/dashboard");
			}
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [page, auth?.isAuth, navigate, errors?.errorText, isPublicPage]);

	if (auth.token && auth.loading) return <Loader />;
	if (general?.isLoading) return <Loader />;

	let pageName = "";
	if (step) {
		pageName = `${page}/${id}/${"[id]"}`;
	} else if (id) {
		if (page === "users" && escapeUsers.includes(id))
			pageName = `${page}/${id}`;
		else if (page === "products" && escapeProducts.includes(id))
			pageName = `${page}/${id}`;
		else if (page === "controls" && escapeControl.includes(id))
			pageName = `${page}/${id}`;
		else if (page === "administration" && escapeAdmin.includes(id))
			pageName = `${page}/${id}`;
		else if (page === "transactions" && escape.includes(id))
			pageName = `${page}/${id}`;
		else if (page === "wallets" && escapeWallet.includes(id))
			pageName = `${page}/${id}`;
		else pageName = `${page}/[id]`;
	} else {
		pageName = `${page}`;
	}

	return generatePage(
		pageName,
		auth?.user?.privilege === "agent"
			? "agent"
			: auth?.user
				? "portal"
				: "guest"
	);
};

export default PageRender;
