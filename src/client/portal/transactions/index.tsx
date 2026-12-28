import React, { useState } from "react";
import { Container } from "reactstrap";
import TransactionsFolder, { TopFolder } from "../../components/Transactions";

const MainTransactions = () => {
	let [subActive, setSubActive] = useState<any>(0);
	return (
		<div className="bg-white">
			<Container>
				<TopFolder subActive={subActive} setSubActive={setSubActive} />
				<TransactionsFolder subActive={subActive} />
			</Container>
		</div>
	);
};

export default MainTransactions;
