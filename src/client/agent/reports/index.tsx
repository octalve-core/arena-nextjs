import axios from "axios";
import moment from "moment";
import React, { useContext, useEffect, useState } from "react";
import { Container } from "reactstrap";
import { MainPaginate } from "../../components/Pagination";
import { TransactionDetails } from "../../components/Transactions";
import { GlobalState } from "../../store/Context";
import { personName } from "../../lib/person";
import { Buttons, EmptyComponent, Loader } from "../../utils";
import { numberWithCommas } from "@/shared/format";

type Period = "day" | "month" | "year";

const TABS: { period: Period; name: string }[] = [
	{ period: "day", name: "Daily report" },
	{ period: "month", name: "Monthly report" },
	{ period: "year", name: "Yearly report" },
];
const PRODUCTS: Record<string, string> = {
	airtime: "Airtime",
	airtime_pin: "Airtime pins",
	data: "Data",
	cables: "TV subscriptions",
	electricity: "Electricity",
	education: "Education pins",
};
const productName = (type: string) => PRODUCTS[type] ?? type;

const PAGE = 20;
/** How far back a year can be picked. */
const YEARS = 10;

// The report's days are Nigerian days wherever the reader is, so "today" and the times shown are too.
const inNigeria = (at?: string | number) => moment(at).utcOffset(60);
const naira = (amount: number) =>
	`₦${numberWithCommas(Number(amount ?? 0).toFixed(2))}`;

const Reports = () => {
	const { setStateName } = useContext(GlobalState);
	const today = inNigeria(Date.now());
	const [period, setPeriod] = useState<Period>("day");
	const [day, setDay] = useState(today.format("YYYY-MM-DD"));
	const [month, setMonth] = useState(today.format("MM"));
	const [year, setYear] = useState(today.format("YYYY"));
	const [page, setPage] = useState(1);
	const [again, setAgain] = useState(0);
	const [report, setReport] = useState<any>(null);
	const [failed, setFailed] = useState("");
	const [thisData, setThisData] = useState<any>(null);

	useEffect(() => {
		setStateName("sales report");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const date =
		period === "day" ? day : period === "month" ? `${year}-${month}` : year;

	useEffect(() => {
		// a date box that was emptied: what is shown stays until there is a date again
		if (!date) return;
		const request = new AbortController();
		axios
			.get("/api/v1/transactions/sales-report", {
				params: { period, date, page, limit: PAGE },
				signal: request.signal,
			})
			.then(res => {
				setReport(res.data);
				setFailed("");
			})
			.catch(err => {
				if (axios.isCancel(err)) return; // another date was picked meanwhile
				setReport(null);
				setFailed(
					err?.response?.data?.error?.[0]?.msg ??
						"The report could not be loaded."
				);
			});
		return () => request.abort();
	}, [period, date, page, again]);

	/** Another period or date starts at its first page. */
	const pick = (change: () => void) => {
		change();
		setPage(1);
		setReport(null);
	};

	const summary = report?.summary;
	const title =
		period === "day"
			? moment(day).format("dddd, D MMMM YYYY")
			: period === "month"
				? moment(`${year}-${month}-01`).format("MMMM YYYY")
				: year;
	const years = Array.from({ length: YEARS }, (_, i) =>
		String(today.year() - i)
	);

	return (
		<div className="bg-white aboutScreen">
			<Container className="py-4 py-md-5">
				<div className="row mx-0 g-2 g-md-3" role="group" aria-label="Period">
					{TABS.map(tab => (
						<div className="col-4 p-1 p-md-3" key={tab.period}>
							<button
								type="button"
								style={{ borderRadius: "30px" }}
								aria-pressed={period === tab.period}
								// the one already shown has nothing to ask for again, so it is left as it is
								onClick={() =>
									period !== tab.period && pick(() => setPeriod(tab.period))
								}
								className={`btn ${
									period === tab.period
										? "btn-primary1"
										: "btn-outline-primary1"
								} py-2 py-md-3 w-100`}
							>
								{tab.name}
							</button>
						</div>
					))}
				</div>

				<div className="d-flex flex-wrap gap-3 my-3">
					{period === "day" && (
						<div>
							<label htmlFor="report-day">Day</label>
							<input
								id="report-day"
								type="date"
								className="form-control py-3"
								max={today.format("YYYY-MM-DD")}
								value={day}
								onChange={e => {
									const { value } = e.target;
									// emptied, or half typed: nothing to ask for yet
									if (value) pick(() => setDay(value));
								}}
							/>
						</div>
					)}
					{period === "month" && (
						<div>
							<label htmlFor="report-month">Month</label>
							<select
								id="report-month"
								className="form-control form-select py-3"
								value={month}
								onChange={e => {
									const { value } = e.target;
									pick(() => setMonth(value));
								}}
							>
								{moment.months().map((name, i) => (
									<option key={name} value={String(i + 1).padStart(2, "0")}>
										{name}
									</option>
								))}
							</select>
						</div>
					)}
					{period !== "day" && (
						<div>
							<label htmlFor="report-year">Year</label>
							<select
								id="report-year"
								className="form-control form-select py-3"
								value={year}
								onChange={e => {
									const { value } = e.target;
									pick(() => setYear(value));
								}}
							>
								{years.map(it => (
									<option key={it}>{it}</option>
								))}
							</select>
						</div>
					)}
				</div>

				<h3 className="h4 Lexend my-3">Sales for {title}</h3>
				{failed ? (
					<div role="alert" className="py-4">
						<p>{failed}</p>
						<Buttons
							title="try again"
							width="w-auto"
							onClick={() => setAgain(again + 1)}
						/>
					</div>
				) : !summary ? (
					<Loader />
				) : (
					<>
						<ul className="row mx-0 g-3 list-unstyled" aria-label="Totals">
							{[
								["Sales", numberWithCommas(summary.count) || "0"],
								["Amount sold", naira(summary.amount)],
								["Profit", naira(summary.profit)],
							].map(([name, value]) => (
								<li className="col-12 col-md-4" key={name}>
									<div className="border rounded p-3 h-100">
										<p className="mb-1">{name}</p>
										<p className="h4 Lexend mb-0">{value}</p>
									</div>
								</li>
							))}
						</ul>
						{summary.count === 0 ? (
							<EmptyComponent subtitle="No sale was completed in this period" />
						) : (
							<>
								<ByProduct rows={summary.byType} />
								<SalesTable sales={report.data} onView={setThisData} />
								<MainPaginate
									// another period is another list, from its first page
									key={`${period} ${date}`}
									pageCount={Math.ceil(report.paginate.total / PAGE)}
									handlePageClick={({ selected }) => setPage(selected + 1)}
								/>
							</>
						)}
						<p className="form-text">
							Completed purchases only, by the Nigerian day they were made on. A
							purchase that is refunded or deleted later leaves the report.
						</p>
					</>
				)}
			</Container>
			<TransactionDetails
				thisData={thisData}
				setThisData={(next: any) => {
					setThisData(next);
					// the dialog can delete a sale: what is behind it is asked for again when it closes
					if (!next) setAgain(count => count + 1);
				}}
				type="all"
				criteria={{}}
			/>
		</div>
	);
};

export default Reports;

const ByProduct = ({ rows }: { rows: any[] }) => (
	<div
		className="table-responsive my-4"
		tabIndex={0}
		role="region"
		aria-label="Sales by product"
	>
		<table className="table">
			<caption className="caption-top">Sales by product</caption>
			<thead>
				<tr>
					<th scope="col">Product</th>
					<th scope="col" className="text-end">
						Sales
					</th>
					<th scope="col" className="text-end">
						Amount
					</th>
					<th scope="col" className="text-end">
						Profit
					</th>
				</tr>
			</thead>
			<tbody>
				{rows.map(row => (
					<tr key={row.type}>
						<th scope="row" className="fw-normal">
							{productName(row.type)}
						</th>
						<td className="text-end">{numberWithCommas(row.count)}</td>
						<td className="text-end">{naira(row.amount)}</td>
						<td className="text-end">{naira(row.profit)}</td>
					</tr>
				))}
			</tbody>
		</table>
	</div>
);

const SalesTable = ({
	sales,
	onView,
}: {
	sales: any[];
	onView: (sale: any) => void;
}) => (
	<div
		className="table-responsive my-4"
		tabIndex={0}
		role="region"
		aria-label="Each sale"
	>
		<table className="table align-middle">
			<caption className="caption-top">Each sale, newest first</caption>
			<thead>
				<tr>
					<th scope="col">Date</th>
					<th scope="col">Product</th>
					<th scope="col">Description</th>
					<th scope="col">Customer</th>
					<th scope="col" className="text-end">
						Amount
					</th>
					<th scope="col" className="text-end">
						Profit
					</th>
					<th scope="col">Action</th>
				</tr>
			</thead>
			<tbody>
				{sales.map(sale => (
					<tr key={sale._id}>
						<td className="text-nowrap">
							{inNigeria(sale.createdAt).format("DD/MM/YYYY hh:mm A")}
						</td>
						<td>{productName(sale.type)}</td>
						<td>{sale.description}</td>
						<td>{personName(sale.user) || "Deleted account"}</td>
						<td className="text-end">{naira(sale.amount)}</td>
						<td className="text-end">{naira(sale.profit)}</td>
						<td>
							<button
								type="button"
								className="btn btn-outline-primary1 text-nowrap"
								aria-label={`View details of ${sale.item_id}`}
								onClick={() => onView(sale)}
							>
								View details
							</button>
						</td>
					</tr>
				))}
			</tbody>
		</table>
	</div>
);
