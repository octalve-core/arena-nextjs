import React, { useContext, useState } from "react";
import { Container } from "reactstrap";
import TransactionsFolder, { TopFolder } from "../../components/Transactions";
import { GlobalState } from "../../store/Context";
import { isAdministrator } from "@/shared/staff";
// import { Link } from "@/client/lib/router";

const MainTransactions = () => {
	let { auth } = useContext(GlobalState),
		[active, setActive] = useState<any>(0),
		[subActive, setSubActive] = useState<any>(0);

	return (
		<div className="bg-white">
			<Container>
				{/* an employee buys nothing, so has no transactions of their own */}
				{isAdministrator(auth?.user) && (
					<div className="btn-group w-100 py-3">
						<button
							className={`btn py-3 text-capitalize fw-bold ${
								active === 0 ? "border-bottom textColor" : ""
							} rounded-0`}
							onClick={() => setActive(0)}
						>
							general transactions
						</button>
						<button
							className={`btn py-3 text-capitalize fw-bold ${
								active === 1 ? "border-bottom textColor" : ""
							} rounded-0`}
							onClick={() => setActive(1)}
						>
							my transactions
						</button>
					</div>
				)}
				<TopFolder
					active={active}
					subActive={subActive}
					setSubActive={setSubActive}
				/>
				<TransactionsFolder active={active} subActive={subActive} />
			</Container>
		</div>
	);
};

export default MainTransactions;
