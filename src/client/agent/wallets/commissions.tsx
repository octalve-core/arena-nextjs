import React, { useContext, useEffect, useState } from "react";
import { GlobalState } from "../../store/Context";
import { Container } from "reactstrap";
import { EmptyComponent } from "../../utils";
import { BonusCommission } from "../../components/Wallets";
import moment from "moment";
import LoadMore, { BottomTab } from "../../components/LoadMore";

const Commissions = () => {
	let { setStateName, auth } = useContext(GlobalState);
	useEffect(() => {
		setStateName("Commission history");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	let [active, setActive] = useState<any>(0);

	return (
		<div className="bg-white aboutScreen">
			<Container className="py-3 py-md-5">
				<h3 className="h5 Lexend">Commission History</h3>
				{auth?.user?.privilege === "agent" && (
					<div className="btn-group w-100 py-3">
						<button
							className={`btn py-3 text-capitalize fw-bold ${
								active === 0 ? "border-bottom textColor" : ""
							} rounded-0`}
							onClick={() => setActive(0)}
						>
							wallet commission
						</button>
						<button
							className={`btn py-3 text-capitalize fw-bold ${
								active === 1 ? "border-bottom textColor" : ""
							} rounded-0`}
							onClick={() => setActive(1)}
						>
							data commission
						</button>
					</div>
				)}
				{active === 1 ? <DataCommission /> : <BonusCommission />}{" "}
			</Container>{" "}
		</div>
	);
};

export default Commissions;

export const DataCommission = () => {
	const { general, numberWithCommas, getDataHistory } = useContext(GlobalState);

	let [state, setState] = useState<any>(null);

	useEffect(() => {
		getDataHistory();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	let [loading, setLoading] = useState<any>(false);
	let handleLoadMore = async () => {
		setLoading(true);

		await getDataHistory({
			limit: Number(
				general?.paginate_data?.nextPage * general?.paginate_data?.limit
			),
		});
		setLoading(false);
	};

	useEffect(() => {
		setState(general?.data);
	}, [general?.data]);

	if (!state) return;

	return (
		<div className="pb-5 my-5">
			<div className="bland row mx-0 py-3 px-0 text-capitalize">
				<div className="col textTrunc fontReduce fw-bold Lexend">S/N</div>
				<div className="col textTrunc fontReduce fw-bold Lexend d-none d-md-flex">
					date
				</div>
				<div className="col textTrunc fontReduce fw-bold Lexend d-none d-md-flex">
					Description
				</div>
				<div className="col textTrunc fontReduce fw-bold Lexend">Amount</div>
				<div className="col textTrunc fontReduce fw-bold Lexend">Sold at</div>
				<div className="col textTrunc fontReduce fw-bold Lexend">Profit</div>
			</div>
			<div className="bland2 row mx-0">
				{state.length === 0 && (
					<EmptyComponent subtitle={"Commission history is empty"} />
				)}
				{state?.map((item, index) => (
					<div key={index} className="row mx-0 py-3 px-0">
						<div className="col textTrunc fontReduce2 my-auto">{index + 1}</div>
						<div className="col textTrunc fontReduce2 my-auto d-none d-md-flex">
							{moment(item?.createdAt).format("DD/MM/YYYY hh:mm A")}
						</div>
						<div className="col textTrunc fontReduce2 my-auto textTrunc textTrunc3 d-none d-md-flex">
							{item?.description}
						</div>
						<div className="col textTrunc fontReduce2 my-auto">
							NGN{" "}
							{numberWithCommas(Number(item?.amount - item?.profit).toFixed(2))}
						</div>
						<div className="col textTrunc fontReduce2 my-auto">
							NGN {numberWithCommas(Number(item?.amount).toFixed(2))}
						</div>
						<div className="col textTrunc fontReduce2 my-auto">
							NGN {numberWithCommas(Number(item?.profit).toFixed(2))}
						</div>
					</div>
				))}
			</div>
			<BottomTab state={state} paginate={general?.paginate_data} />
			<LoadMore
				next={general?.paginate_data?.next}
				handleLoadMore={handleLoadMore}
				loading={loading}
			/>
		</div>
	);
};
