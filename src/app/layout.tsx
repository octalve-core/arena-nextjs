import type { Metadata, Viewport } from "next";
import AppHost from "@/client/shell/AppHost";
import DevEmailInbox from "@/client/components/dev/DevEmailInbox";
import { devToolsEnabled } from "@/shared/dev-tools";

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

const fonts = [
	"https://fonts.googleapis.com/css2?family=Inter:wght@200;300;400;500&family=Roboto+Condensed:ital,wght@0,300;0,400;0,700;1,300;1,400;1,700&display=swap",
	"https://fonts.googleapis.com/css2?family=KoHo:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600;1,700&family=Roboto+Condensed:ital,wght@0,300;0,400;0,700;1,300;1,400;1,700&display=swap",
	"https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;0,800;0,900;1,100;1,200;1,300;1,400;1,500;1,600;1,700;1,800;1,900&display=swap",
];

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html lang="en">
			<head>
				{fonts.map(href => (
					<link key={href} rel="stylesheet" href={href} />
				))}
			</head>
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
