"use client";

import HomeThree from "../guest/home-three";
import { hasServerLanding } from "./AppHost";

/** The server-rendered landing page (rendered into the first HTML for `/`). */
export default function Landing() {
	// the app has its own <main> around the page (Routes.tsx); on its own the landing page needs one
	return hasServerLanding ? (
		<main>
			<HomeThree />
		</main>
	) : null;
}
