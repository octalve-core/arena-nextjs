"use client";

import HomeThree from "../guest/home-three";
import { hasServerLanding } from "./AppHost";

/** The server-rendered landing page (rendered into the first HTML for `/`). */
export default function Landing() {
	return hasServerLanding ? <HomeThree /> : null;
}
