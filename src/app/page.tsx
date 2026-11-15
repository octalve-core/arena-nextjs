import Landing from "@/client/shell/Landing";

// Server-rendered landing page. AppHost (root layout) swaps in the full app
// for signed-in visitors and for every other URL.
export default function HomePage() {
	return <Landing />;
}
