import React, { useContext, useState, useEffect } from "react";
import { useParams, useSearchParams } from "@/client/lib/router";
import { Container } from "reactstrap";
import { GlobalState } from "../../../store/Context";
import {
	TransactionDetails,
	NewPaginate,
} from "../../../components/Transactions";
import { Loader } from "../../../utils";

const UserPurchase = () => {
	const { users, setStateName, manageUserActiveness } = useContext(GlobalState),
		[state, setState] = useState<any>(null),
		params = useParams(),
		[getSearch] = useSearchParams(),
		[thisData, setThisData] = useState<any>(null);

	useEffect(() => {
		setStateName(
			`${
				getSearch?.get("name")
					? getSearch?.get("name")?.split("_")?.join(" ")
					: ""
			}'s purchase history`
		);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	useEffect(() => {
		let getUserDetails = async () => {
			await manageUserActiveness(params?.step, "purchase", "", "get");
		};
		getUserDetails();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [params?.step]);

	useEffect(() => {
		if (users?.isFoundPurchase) setState(users?.purchaseHistory);
	}, [users?.purchaseHistory, params?.step, users?.isFoundPurchase]);

	if (!state) return;

	return (
		<div className="py-4 bg-white aboutScreen">
			{users?.isFoundPurchaseLoading ? (
				<Loader />
			) : (
				<Container className="py-5">
					<NewPaginate
						state={state}
						setState={setState}
						setThisData={setThisData}
						type={"purchase"}
						criteria={{
							id: params?.step,
						}}
					/>
					<TransactionDetails
						thisData={thisData}
						setThisData={setThisData}
						type={"purchase"}
						criteria={{
							id: params?.step,
						}}
					/>
				</Container>
			)}
		</div>
	);
};

export default UserPurchase;
