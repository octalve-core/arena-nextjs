import React, { useContext, useEffect } from "react";
import { Container } from "reactstrap";
import { STAFF_ROLE_NAMES, STAFF_ROLES } from "@/shared/staff";
import { HubTiles } from "../../components/Staff/tiles";
import { GlobalState } from "../../store/Context";

const Administration = () => {
	const { setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("administration");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return (
		<div className="bg-white aboutScreen">
			<Container className="py-4 py-md-5">
				<HubTiles
					list={[
						{ name: "Manage admins", link: "/administration/admins" },
						{ name: "Manage employees", link: "/administration/employees" },
					]}
				/>
				<div className="px-2 col-lg-9">
					<h3 className="h5 Lexend">Who may do what</h3>
					<dl>
						<dt>Administrator</dt>
						<dd className="mb-3">
							Everything on this site, including prices, wallets, settings and
							who works here.
						</dd>
						{STAFF_ROLE_NAMES.map(role => (
							<React.Fragment key={role}>
								<dt>{STAFF_ROLES[role].label}</dt>
								<dd className="mb-3">{STAFF_ROLES[role].summary}</dd>
							</React.Fragment>
						))}
					</dl>
				</div>
			</Container>
		</div>
	);
};

export default Administration;
