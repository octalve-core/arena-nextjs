import React, { useContext, useEffect, useState } from "react";
import { Container } from "reactstrap";
import { GlobalState } from "../../store/Context";
import moment from "moment";
import { MainPaginate, MainRanger } from "../../components/Transactions";
import { timesLabel } from "../../lib/count";
import { TableScroll } from "../../utils";

const Provider = () => {
	let { setStateName, stat, getProviderStat } = useContext(GlobalState);
	useEffect(() => {
		setStateName("Provider Wallet Stat");
		getProviderStat({ route: "/manage-wallet-provider" }); // eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	let [active, setActive] = useState<any>(0),
		[daily, setDaily] = useState<any>(null),
		[weekly, setWeekly] = useState<any>(null),
		[monthly, setMonthly] = useState<any>(null);

	useEffect(() => {
		setDaily(stat?.data?.daily);
		setWeekly(stat?.data?.weekly);
		setMonthly(stat?.data?.monthly);
	}, [stat?.data]);

	let tabControl = ["Daily", "weekly", "monthly"];
	return (
		<div className="bg-white aboutScreen">
			<Container className="py-3 py-md-5">
				<div>
					<div className="btn-group w-100 py-3">
						{tabControl?.map((item, i) => (
							<button
								key={i}
								className={`btn py-3 text-capitalize fw-bold ${
									active === i ? "border-bottom textColor" : ""
								} rounded-0`}
								onClick={() => setActive(i)}
							>
								{item}
							</button>
						))}
					</div>
					{active === 2 ? (
						<MainProviderStatData state={monthly} factor="month" />
					) : active === 1 ? (
						<MainProviderStatData state={weekly} factor="week" />
					) : (
						<MainProviderStatData state={daily} factor="day" />
					)}
				</div>
			</Container>{" "}
		</div>
	);
};

export default Provider;

/** The ways money reaches a wallet, as `/wallet/manage-wallet-provider` names their figures. */
const providers = [
	{ key: "monnify", label: "Monnify" },
	{ key: "flutter", label: "Flutterwave" },
	{ key: "paystack", label: "Paystack" },
	{ key: "budpay", label: "BudPay" },
	{ key: "manual", label: "Manual total" },
];

let MainProviderStatData = ({ state, factor }: any) => {
	let { numberWithCommas, nairaSign } = useContext(GlobalState);

	let [range, setRange] = useState<any>(10);

	const [itemOffset, setItemOffset] = useState<any>(0);
	const endOffset = itemOffset + range;
	if (!state) return;

	const currentItems = state.slice(itemOffset, endOffset);
	const pageCount = Math.ceil(state.length / range);

	const handlePageClick = event => {
		const newOffset = (event.selected * range) % state.length;
		setItemOffset(newOffset);
	};

	const sum = (field: string) =>
		state.reduce((ac, i) => ac + Number(i?.[field] || 0), 0);
	const total = providers.reduce((ac, p) => ac + sum(`${p.key}Total`), 0);
	// the count goes under the amount; a non-breaking space keeps the sign with its number
	const figures = (amount: any, count: any) => (
		<>
			{nairaSign}
			{"\u00a0"}
			{numberWithCommas(Number(amount || 0).toFixed(2))}
			<span className="d-none d-md-block">({timesLabel(count)})</span>
		</>
	);

	return (
		<>
			<div className="py-5">
				<MainRanger setRange={setRange} range={range} />
				<TableScroll label="Money by payment provider" className="wideTable">
					<div className="bland row mx-0 py-3 px-0 text-capitalize">
						<div className="col textTrunc fontReduce fw-bold Lexend">
							{factor}
						</div>
						{providers.map(p => (
							<div
								key={p.key}
								className="col textTrunc fontReduce fw-bold Lexend"
							>
								{p.label}
							</div>
						))}
					</div>
					<div className="bland2 row mx-0">
						{currentItems?.map((item, index) => (
							<div key={index} className="row mx-0 py-3 px-0 border-bottom">
								<div className="col text-capitalize textTrunc fontReduce3 textTrunc2 my-auto">
									{factor === "day"
										? moment().dayOfYear(item?.[factor])?.format("Do MMM, YYYY")
										: factor === "week"
											? moment().week(item?.[factor])?.format("Do MMMM, YYYY")
											: moment()
													.month(item?.[factor] - 1)
													?.format("MMMM, YYYY")}
									{/* {factor} {item?.[factor]} */}
								</div>
								{providers.map(p => (
									<div
										key={p.key}
										className="col textTrunc fontReduce3 textTrunc2 my-auto"
									>
										{figures(item?.[`${p.key}Total`], item?.[`${p.key}Count`])}
									</div>
								))}
							</div>
						))}
					</div>
					<MainPaginate
						handlePageClick={handlePageClick}
						pageCount={pageCount}
					/>
					<div className="bland row mx-0 py-3 px-0 text-capitalize">
						<div className="col fontReduce fw-bold Lexend"></div>
						{providers.map(p => (
							<div key={p.key} className="col fontReduce fw-bold Lexend">
								{figures(sum(`${p.key}Total`), sum(`${p.key}Count`))}
							</div>
						))}
					</div>
				</TableScroll>
				<div className="py-3">
					<h2 className="Lexend">
						Total: {nairaSign} {numberWithCommas(Number(total).toFixed(2))}
					</h2>
				</div>
			</div>
		</>
	);
};
