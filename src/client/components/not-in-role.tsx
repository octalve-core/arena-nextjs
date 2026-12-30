import React, { useContext, useEffect } from "react";
import { Container } from "reactstrap";
import { Link } from "@/client/lib/router";
import { staffRoleLabel } from "@/shared/staff";
import { GlobalState } from "../store/Context";

/** What an employee sees at the address of a page that is not in their role (ADR 0017). */
const NotInRole = () => {
	const { auth, setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("Not available");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return (
		<section className="aboutScreen bg-white">
			<Container className="py-5">
				<h3 className="h4 Lexend">This page is not part of your role</h3>
				<p>
					Your role is {staffRoleLabel(auth?.user?.staffRole)}. If you need this
					page for your work, ask an administrator to change your role.
				</p>
				<Link to="/dashboard" className="btn btn-primary1 py-3 px-4">
					Back to your dashboard
				</Link>
			</Container>
		</section>
	);
};

export default NotInRole;
