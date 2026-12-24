import React, { useContext, useState, useEffect } from "react";
import { useParams, useSearchParams } from "@/client/lib/router";
import { Container } from "reactstrap";
import { GlobalState } from "../../../store/Context";
import {
	TransactionDetails,
	NewPaginate,
} from "../../../components/Transactions";
import { Loader } from "../../../utils";
import { customerTitle } from "../../../lib/person";

const UserPurchase = () => {
	const { users, setStateName, manageUserActiveness } = useContext(GlobalState),
		[state, setState] = useState<any>(null),
		params = useParams(),
		[getSearch] = useSearchParams(),
		[thisData, setThisData] = useState<any>(null);

	const title = customerTitle(
		"purchase history",
		users?.all_users?.find(item => item?._id === params?.step),
		getSearch?.get("name")
	);
	useEffect(() => {
		setStateName(title);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [title]);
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
