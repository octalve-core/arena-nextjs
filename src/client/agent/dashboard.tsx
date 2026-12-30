import React, { useContext } from "react";
import Dashboard from "../components/Dashboard";
import StaffDashboard from "../components/Staff/dashboard";
import { isEmployee } from "@/shared/staff";
import { GlobalState } from "../store/Context";
const icon1 = "/Assets/Group%20(4).png";
const icon2 = "/Assets/Hands%20Give.png";
const icon3 = "/Assets/Group%20(3).png";
const icon4 = "/Assets/Group%20(5).png";

const MainDashboard = () => {
	const { auth, wallet, users, numberWithCommas, nairaSignNeutral } =
		useContext(GlobalState);
	let usersArr = [
		{
			name: "total users",
			number: users?.paginate?.total
				? numberWithCommas(users?.paginate?.total)
				: users?.all_users?.length
					? numberWithCommas(users?.all_users?.length)
					: 0,
			color: "linear-gradient(90deg, #CC0CD0 16.14%, #0E102D 101.45%)",
			link: "/users",
			icon: icon1,
		},
		{
			name: "wallet balance",
			number: `${nairaSignNeutral}${
				wallet?.balance?.available
					? numberWithCommas(Number(wallet?.balance?.available).toFixed(2))
					: 0
			}`,
			color: "linear-gradient(90deg, #C34C69 16.14%, #9E1A2A 101.45%)",
			link: "/wallets/my-wallet",
			type: "amount",
			icon: icon2,
		},
		{
			name: "total commission",
			number: `${nairaSignNeutral}${
				wallet?.wallet_details?.commissionTotal
					? numberWithCommas(
							Number(wallet?.wallet_details?.commissionTotal).toFixed(2)
						)
					: 0
			}`,
			color: "linear-gradient(90.18deg, #287E97 -52.19%, #144468 81.92%)",
			link: "/wallets/commissions",
			icon: icon3,
		},
		{
			name: "total expenses",
			number: `${nairaSignNeutral}${
				wallet?.wallet_details?.purchase
					? numberWithCommas(
							Number(wallet?.wallet_details?.purchase).toFixed(2)
						)
					: 0
			}`,
			color: "linear-gradient(90.18deg, #527B88 -52.19%, #357AAF 81.92%)",
			link: "/transactions",
			icon: icon4,
		},
		{
			name: "today's successful transaction count",
			number: wallet?.wallet_details?.transactions?.dayCount
				? numberWithCommas(
						Number(wallet?.wallet_details?.transactions?.dayCount)
					)
				: 0,
			color: "linear-gradient(90.18deg, #4D8223 -52.19%, #0F5A16 81.92%)",
			icon: icon2,
			button: true,
		},
	];

	if (isEmployee(auth?.user)) return <StaffDashboard />;
	return <Dashboard usersArr={usersArr} />;
};

export default MainDashboard;
