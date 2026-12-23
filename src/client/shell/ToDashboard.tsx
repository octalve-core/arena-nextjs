import React, { useEffect } from "react";
import { useNavigate } from "@/client/lib/router";

/**
 * Sends the agent from the site's front page to their dashboard. Not a page: it used to live in `agent/home.tsx`,
 * which also made `/home` a routable page that did nothing but this and that nothing linked to (WT-010).
 */
const ToDashboard = () => {
	const navigate = useNavigate();
	useEffect(() => {
		navigate("/dashboard");
	}, [navigate]);
	return <></>;
};

export default ToDashboard;
