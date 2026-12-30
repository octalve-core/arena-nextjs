import React, { useContext, useEffect, useState } from "react";
import { Container } from "reactstrap";
import { PendingHistory, PendingWalletDetails } from "../../components/Wallets";
import { GlobalState } from "../../store/Context";

/**
 * Wallet funding and transfers that wait for a decision. The administrator also finds them under "my wallet"; the
 * finance role has no wallet of its own, so they have a page.
 */
const Approvals = () => {
	const { setStateName } = useContext(GlobalState);
	const [thisData, setThisData] = useState<any>(null);
	useEffect(() => {
		setStateName("funding approvals");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return (
		<div className="bg-white aboutScreen">
			<Container className="py-3 py-md-5">
				<PendingHistory setThisData={setThisData} />
				<PendingWalletDetails thisData={thisData} setThisData={setThisData} />
			</Container>
		</div>
	);
};

export default Approvals;
