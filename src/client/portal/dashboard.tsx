import React, { useContext } from "react";
import Dashboard from "../components/Dashboard";
import { GlobalState } from "../store/Context";
const icon1 = "/Assets/Hands%20Give.png";
const icon2 = "/Assets/Stuck%20at%20Home%20Mailing%20List.png";
const icon3 = "/Assets/Ol%C3%A1%20Playing%20Video%20Games.png";
const icon4 = "/Assets/Group%20(5).png";
import { productArr } from "../components/Products";

const MainDashboard = () => {
	const { wallet, numberWithCommas, notifications, nairaSignNeutral } =
		useContext(GlobalState);
	let usersArr = [
		{
			name: "wallet balance",
			number: `${nairaSignNeutral} ${
				wallet?.balance?.available
					? numberWithCommas(Number(wallet?.balance?.available).toFixed(2))
					: 0
			}`,
			color: "linear-gradient(90deg, #DE0DE2 16.14%, #0E102D 101.45%)",
			link: "/wallets/my-wallet",
			type: "amount",
			icon: icon1,
		},
		{
			name: "total Notification",
			number: notifications?.paginate?.total
				? numberWithCommas(notifications?.paginate?.total)
				: 0,
			color: "linear-gradient(90deg, #F45F83 16.14%, #9E1A2A 101.45%)",
			link: "/notifications",
			icon: icon2,
		},
		{
			name: "total products",
			number: productArr?.length,
			color: "linear-gradient(90.18deg, #3199B7 -52.19%, #144468 81.92%)",
			link: "/products",
			icon: icon3,
		},
		{
			name: "total expenses",
			number: `${nairaSignNeutral} ${
				wallet?.wallet_details?.purchase
					? numberWithCommas(
							Number(wallet?.wallet_details?.purchase).toFixed(2)
						)
					: 0
			}`,
			color: "linear-gradient(90.18deg, #84C7DB -52.19%, #377FB6 81.92%)",
			link: "/transactions",
			icon: icon4,
		},
	];
	return <Dashboard usersArr={usersArr} />;
};

export default MainDashboard;
