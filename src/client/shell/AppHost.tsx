"use client";

import { Suspense, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { TOKEN } from "../store/Actions/ActionTypes";
import { hidePreloader } from "../lib/preloader";

// The dashboard/auth app is browser-only (window/localStorage/jQuery at module scope).
const App = dynamic(() => import("./App"), { ssr: false });

/** Deployments whose `/` is the standalone, server-rendered landing page. */
export const hasServerLanding =
	process.env.NEXT_PUBLIC_AGENT_NAME === "DataArena" ||
	process.env.NEXT_PUBLIC_PROVIDER_NAME === "Spike Mobile";

/**
 * Lives in the ROOT layout on purpose. The Next.js App Router remounts a page
 * whenever its URL params change, which would rebuild the whole SPA (state,
 * toasts, modals) on every in-app navigation. Layouts persist, so the app is
 * mounted once and then follows the URL itself (see Routes.tsx / PageRender.tsx).
 *
 * - `/` for a signed-out visitor: show the server-rendered landing (`children`).
 * - anything else, or a returning signed-in visitor: mount the app and keep it.
 */
export default function AppHost({ children }: { children: React.ReactNode }) {
	const pathname = usePathname();
	const [showApp, setShowApp] = useState(pathname !== "/" || !hasServerLanding);

	useEffect(() => {
		if (pathname !== "/") setShowApp(true);
	}, [pathname]);

	useEffect(() => {
		if (showApp) return;
		let signedIn = false;
		try {
			signedIn = !!localStorage.getItem(TOKEN);
		} catch {
			// storage blocked: treat as signed out
		}
		if (signedIn) setShowApp(true);
		else hidePreloader();
	}, [showApp]);

	if (!showApp) return <>{children}</>;
	return (
		<Suspense fallback={null}>
			<App />
		</Suspense>
	);
}
