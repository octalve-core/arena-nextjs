import React, { useEffect, useContext, useState } from "react";
import { Link, useParams } from "@/client/lib/router";
import { Container } from "reactstrap";
import { GlobalState } from "../../store/Context";
import { MakeWallet } from "./manual";
import { mayCall, mayOpen } from "@/shared/staff";

const ManageWallet = () => {
	let { auth, setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("Manage Wallet");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	let params = useParams(),
		controlsTab = [
			{
				name: "my wallet",
				type: "link",
				link: `/${params?.page}/my-wallet`,
				color: "linear-gradient(90deg, #CC0CD0 16.14%, #0E102D 101.45%)",
				textColor: "white",
			},
			// {
			// 	name: "general wallet details",
			// 	type: "link",
			// 	link: `/${params?.page}/manage-wallet`,
			// 	color: "linear-gradient(90deg, #F45F83 16.14%, #9E1A2A 101.45%)",
			// 	textColor: "white",
			// },
			{
				name: "Wallet provider stat",
				type: "link",
				link: `/${params?.page}/provider`,
				color: "linear-gradient(96.86deg, #F2E553 18.88%, #FF9900 125.77%)",
				textColor: "#000",
			},
			{
				name: "general transaction stat",
				type: "link",
				link: `/${params?.page}/manage-transactions`,
				color: "linear-gradient(90.18deg, #287E97 -52.19%, #144468 81.92%)",
				textColor: "white",
			},
			{
				name: "manage transaction stat",
				type: "link",
				link: `/${params?.page}/find-transactions`,
				color:
					"linear-gradient(96.86deg, rgba(83, 242, 147, 0.8) 18.88%, rgba(158, 255, 0, 0.8) 125.77%)",
				textColor: "#000",
			},
			{
				name: "Data profit",
				type: "link",
				link: `/${params?.page}/bonus-data`,
				color: "linear-gradient(90deg, #B55673 16.14%, #C24F56 101.45%)",
				textColor: "white",
			},
			{
				name: "give bonus",
				type: "link",
				link: `/${params?.page}/give-bonus`,
				color: "linear-gradient(90.18deg, #4D8223 -52.19%, #0F5A16 81.92%)",
				textColor: "white",
			},
			{
				name: "manual top up",
				type: "link",
				link: `/${params?.page}/manual`,
				color: "linear-gradient(90deg, #D93064 16.14%, #C20E19 101.45%)",
				textColor: "white",
			},
			{
				textColor: "white",
				name: "add transaction",
				type: "link",
				link: `/transactions/add`,
				color: "linear-gradient(90deg, #CC0CD0 16.14%, #0E102D 101.45%)",
			},
			{
				textColor: "white",
				name: "direct debit",
				type: "button",
				link: `debit`,
				color: "linear-gradient(90.18deg, #287E97 -52.19%, #144468 81.92%)",
			},
			{
				type: "link",
				name: "Wallet funding",
				link: `/${params?.page}/wallet-funding`,
				color: "linear-gradient(96.86deg, #F2E553 18.88%, #FF9900 125.77%)",
				textColor: "#000",
			},
			{
				type: "link",
				name: "Funding approvals",
				link: `/${params?.page}/approvals`,
				color: "linear-gradient(90.18deg, #4D8223 -52.19%, #0F5A16 81.92%)",
				textColor: "white",
			},
		].filter(tile =>
			tile.type === "link"
				? mayOpen(auth?.user, tile.link.slice(1))
				: mayCall(auth?.user, "POST /wallet/manage-wallet-debit-user")
		),
		[isOpen, setIsOpen] = useState<any>(false),
		toggle = () => {
			setIsOpen(!isOpen);
		};

	return (
		<div className="bg-white aboutScreen">
			<Container>
				<div className="row mx-0 g-2 g-md-4 py-4 py-md-5">
					{controlsTab?.map((item, i) => {
						const style = {
							background: item?.color,
							borderRadius: "30px",
							color: item?.textColor ? item?.textColor : "#000",
						};
						const label = (
							<span className="textTrunc fontInherit">{item?.name}</span>
						);
						return (
							<div className="col-6 col-md-4 productCard" key={i}>
								{item?.type === "link" ? (
									<Link
										to={item?.link}
										className="d-flex align-items-center justify-content-center text2 myCursor text-decoration-none h-100 eachProduct fontReduceBig textTrunc p-2 p-md-0 py-3 py-md-0 h-100"
										style={style}
									>
										{label}
									</Link>
								) : (
									<button
										type="button"
										onClick={() => {
											if (item?.link === "debit") toggle();
										}}
										className="w-100 d-flex align-items-center justify-content-center text2 text-capitalize myCursor text-decoration-none h-100 eachProduct fontReduceBig textTrunc p-2 p-md-0 py-3 py-md-0 h-100"
										style={{ ...style, border: 0 }}
									>
										{label}
									</button>
								)}
							</div>
						);
					})}
				</div>
			</Container>
			<MakeWallet isOpen={isOpen} back={toggle} debit />
		</div>
	);
};

export default ManageWallet;
