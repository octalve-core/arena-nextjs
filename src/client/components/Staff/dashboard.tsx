import React, { useContext, useEffect } from "react";
import { Container } from "reactstrap";
import { isStaffRole, mayOpen, STAFF_ROLES } from "@/shared/staff";
import { GlobalState } from "../../store/Context";
import { HubTiles } from "./tiles";

const WORK = [
	{ page: "users", name: "Customers" },
	{ page: "transactions", name: "Transactions" },
	{ page: "reports", name: "Sales report" },
	{ page: "wallets/approvals", name: "Funding approvals" },
	{ page: "wallets", name: "Wallet figures" },
	{ page: "notifications", name: "Notifications" },
	{ page: "faqs", name: "FAQs" },
	{ page: "settings", name: "My account" },
];

/** An employee's first page: what their role is, and the way to each screen in it (ADR 0017). */
const StaffDashboard = () => {
	const { auth, setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("dashboard");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	const role = auth?.user?.staffRole;
	return (
		<div className="bg-white aboutScreen">
			<Container className="py-4 py-md-5">
				<div className="px-2 col-lg-9">
					<h3 className="h4 Lexend">
						{isStaffRole(role) ? STAFF_ROLES[role].label : "Your account"}
					</h3>
					<p>
						{isStaffRole(role)
							? STAFF_ROLES[role].summary
							: "Your role has not been set up yet. Please ask an administrator."}
					</p>
				</div>
				<HubTiles
					list={WORK.filter(item => mayOpen(auth?.user, item.page)).map(
						item => ({ name: item.name, link: `/${item.page}` })
					)}
				/>
			</Container>
		</div>
	);
};

export default StaffDashboard;
