import React, { useContext, useEffect } from "react";
import { GlobalState } from "../../store/Context";
import { Container } from "reactstrap";
import { BonusCommission } from "../../components/Wallets";

const Commissions = () => {
	let { setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("Commission history");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return (
		<div className="bg-white aboutScreen">
			<Container className="py-3 py-md-5">
				<h3 className="h5 Lexend">Commission History</h3>
				<BonusCommission />{" "}
			</Container>{" "}
		</div>
	);
};

export default Commissions;
