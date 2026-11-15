import React, { useEffect } from "react";
import { useNavigate } from "@/client/lib/router";

const Home = () => {
	let navigate = useNavigate();
	useEffect(() => {
		navigate("/dashboard");
	}, [navigate]);
	return <></>;
};

export default Home;
