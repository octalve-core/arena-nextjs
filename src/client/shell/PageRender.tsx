import React, { Suspense, lazy, useEffect } from "react";
import { useContext } from "react";
import { useParams, useNavigate } from "@/client/lib/router";
import { ErrorPage } from "../components";
import { GlobalState } from "../store/Context";
import { Loader } from "../utils";
import { pageRegistry } from "./pageRegistry";
import { isMembersPage, pageNameFor } from "./pageName";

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
		navigate = useNavigate();
	const pageName = pageNameFor(page, id, step);

	// Public pages (guest/*, e.g. /forget-password, /about) must stay reachable
	// by direct URL. Legacy behaviour bounced every signed-out visit to "/" as
	// soon as the initial session check failed with a 401.
	const isPublicPage = !id && Boolean(pageRegistry[`guest/${page}`]);
	// no token is the one sure sign of being signed out: with a token the check may still be running
	const mustSignIn =
		!auth?.isAuth &&
		!auth?.token &&
		!auth?.loading &&
		isMembersPage(pageRegistry, pageName);

	useEffect(() => {
		if (mustSignIn) navigate("/login", { replace: true });
	}, [mustSignIn, navigate]);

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
	if (mustSignIn) return <Loader />;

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
