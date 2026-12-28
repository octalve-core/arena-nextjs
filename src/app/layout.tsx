import type { Metadata, Viewport } from "next";
import AppHost from "@/client/shell/AppHost";
import DevEmailInbox from "@/client/components/dev/DevEmailInbox";
import { devToolsEnabled } from "@/shared/dev-tools";

// The fonts come with the app: from another server they held up the whole page when it was slow (ISS-0088).
import "@fontsource/nunito/400.css";
import "@fontsource/lexend/400.css";
// Global styles, in the same order the legacy app loaded them.
import "@/client/styles/index.css";
import "@/client/styles/app.css";
import "bootstrap/dist/css/bootstrap.css";
import "react-toastify/dist/ReactToastify.css";
import "aos/dist/aos.css";
import "./preloader.css";

const agentName = process.env.NEXT_PUBLIC_AGENT_NAME;
const icon = process.env.NEXT_PUBLIC_IMAGE_URL || "/Images/logo.png";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export const metadata: Metadata = {
	metadataBase: siteUrl ? new URL(siteUrl) : undefined,
	title:
		"Cheap VTU Website in Nigeria | Buy Data, Airtime & Pay Bills – DataArena",
	description:
		"Buy cheap data, airtime, pay electricity bills and subscribe to TV in Nigeria. Fast, secure and affordable VTU platform.",
	keywords:
		"VTU Nigeria, cheap data Nigeria, buy airtime online, VTU website, bill payment Nigeria, data reseller Nigeria",
	applicationName: agentName,
	openGraph: {
		type: "website",
		siteName: agentName,
		title:
			"Cheap VTU Website in Nigeria | Buy Data, Airtime & Pay Bills – DataArena",
		description:
			"Buy cheap data, airtime, pay electricity bills and subscribe to TV in Nigeria. Fast, secure and affordable VTU platform.",
		images: icon ? [icon] : undefined,
	},
	icons: { icon, apple: icon },
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	themeColor: "#01579b",
};

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="en">
			<body>
				<div id="app-preloader" className="preloader">
					<div className="lds-ellipsis centered">
						<div className="blob-1" />
						<div className="blob-2" />
					</div>
				</div>
				<AppHost>{children}</AppHost>
				{/* Decided when the page is built (like every NEXT_PUBLIC_ value); the API route re-checks at request
				    time and answers 404 where the tools are off, so a stale build can never expose anything. ADR 0011. */}
				{devToolsEnabled() ? <DevEmailInbox /> : null}
			</body>
		</html>
	);
}
