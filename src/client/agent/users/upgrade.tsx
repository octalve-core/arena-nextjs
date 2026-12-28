import React, { useContext, useEffect, useState } from "react";
import { Container } from "reactstrap";
import { ThreeBoxBar } from "../../components/Users";
const icon1 = "/Assets/Analythics.png";
const icon2 = "/Assets/%D0%A1oding.png";
const icon3 = "/Assets/Money.png";
import { GlobalState } from "../../store/Context";
import { Buttons, EmptyComponent, TableScroll } from "../../utils";
const user = "/Assets/avatar3.png";
import moment from "moment";
import { BiCog } from "react-icons/bi";
import { ModalComponents } from "../../components";
import { IconButton } from "../../components/icon-button";

const UpgradeMain = () => {
	let { setStateName, upgrade, numberWithCommas } = useContext(GlobalState);
	useEffect(() => {
		setStateName("upgrade list");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	// `|| 0`: the store's formatter renders nothing for zero (ISS-0077)
	let upgradeArr = [
		{
			icon: icon1,
			name: "total",
			number: upgrade?.upgrade?.length
				? numberWithCommas(upgrade?.upgrade?.length)
				: 0,
			color: "linear-gradient(90.18deg, #84C7DB -52.19%, #377FB6 81.92%)",
		},
		{
			icon: icon2,
			name: "approved",
			number: upgrade?.upgrade
				? numberWithCommas(
						upgrade?.upgrade?.filter(item => item?.statusText === "approved")
							?.length
					) || 0
				: 0,
			color: "linear-gradient(90deg, #D88ADA 16.14%, #CA64FB 101.45%)",
		},
		{
			icon: icon3,
			name: "declined",
			number: upgrade?.upgrade
				? numberWithCommas(
						upgrade?.upgrade?.filter(item => item?.statusText === "declined")
							?.length
					) || 0
				: 0,
			color: "linear-gradient(96.86deg, #F4EA75 18.88%, #F7BA5E 125.77%)",
			textColor: "#000",
		},
	];
	return (
		<div className="bg-white">
			<Container>
				<ThreeBoxBar list={upgradeArr} />
				<UserListOne />
			</Container>
		</div>
	);
};

export default UpgradeMain;

export const UserListOne = () => {
	const { upgrade, manageUpgrade } = useContext(GlobalState);
	let [data, setData] = useState<any>(null),
		[isOpen, setIsOpen] = useState<any>(false),
		[loading, setLoading] = useState<any>(false),
		[loading2, setLoading2] = useState<any>(false),
		[submit, setSubmit] = useState<any>(false),
		[mainUser, setMainUser] = useState<any>(null),
		[reason, setReason] = useState<any>(""),
		toggle = () => {
			if (isOpen) {
				setMainUser(null);
			}
			setIsOpen(!isOpen);
		};

	useEffect(() => {
		setData(upgrade?.upgrade);
	}, [upgrade?.upgrade]);

	useEffect(() => {
		manageUpgrade();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => {
		if (submit && upgrade?.isUpdated) {
			setIsOpen(false);
			setMainUser(null);
			setSubmit(false);
			setReason("");
		}
	}, [submit, upgrade?.isUpdated]);

	if (!data) return;

	let handleSubmit = type => async () => {
		if (type === "decline") if (!reason) return;

		if (type === "approve") setLoading(true);
		else setLoading2(true);

		await manageUpgrade({ ...mainUser, reason }, type);
		// both, whichever was pressed: "approve" used to be left spinning (and so disabled) for every later request
		setLoading(false);
		setLoading2(false);

		setSubmit(true);
	};

	return (
		<div className="pb-5 my-5">
			<TableScroll label="Upgrade requests">
				<div className="bland row mx-0 py-3 text-capitalize">
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						Name
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						date
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						Email
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						privilege
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						wants to be
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend">
						status
					</div>
					<div className="col textTrunc text-uppercase fontReduce fw-bold Lexend text-center">
						Action
					</div>
				</div>
				<div className="bland2 row mx-0">
					{data?.length === 0 ? (
						<EmptyComponent subtitle={"Request list is empty"} />
					) : (
						data?.map((item, index) => (
							<div key={index} className="row mx-0 p-3 border-bottom">
								<div className="col fontReduce2 textTrunc my-auto">
									<div className="d-flex align-items-center w-100">
										<img
											src={item?.user?.avatar ? item?.user?.avatar?.url : user}
											alt="User"
											className="img-fluid rounded-circle d-none d-md-flex imgFluid"
											style={{
												height: "3rem",
												width: "3rem",
											}}
										/>
										<span className="fontInherit my-0 ps-0 ps-md-1 textTrunc textTrunc2 fontReduce w-100">
											{item?.user?.lastName} {item?.user?.firstName}
										</span>
									</div>
								</div>
								<div className="col fontReduce2 textTrunc my-auto ">
									{moment(item?.createdAt).format("DD/MM/YYYY")}
								</div>
								<div className="col fontReduce2 textTrunc my-auto ">
									{item?.user?.email}
								</div>
								<div className="col fontReduce2 textTrunc my-auto  text-capitalize">
									{item?.user?.privilege}
								</div>
								{/* what is being asked for: the agent charges a fee by approving, so it must be on screen */}
								<div className="col fontReduce2 textTrunc my-auto  text-capitalize">
									{item?.privilege}
								</div>
								<div className="col fontReduce2 textTrunc my-auto  text-capitalize">
									{item?.statusText}
								</div>
								<div className="col fontReduce2 textTrunc my-auto text-center">
									{!item?.status && (
										<IconButton
											label={`Answer ${item?.user?.lastName} ${item?.user?.firstName}'s ${item?.privilege} request`}
											onClick={() => {
												setMainUser(item);
												toggle();
											}}
										>
											<BiCog className="iconDash" aria-hidden="true" />
										</IconButton>
									)}
								</div>
							</div>
						))
					)}
				</div>
			</TableScroll>
			<ModalComponents
				title={`${mainUser?.user?.lastName} ${mainUser?.user?.firstName}'s request to become a ${mainUser?.privilege}`}
				isOpen={isOpen}
				back={toggle}
			>
				<div className="mb-3">
					<label htmlFor="Decline">If decline, Give reason</label>
					<textarea
						id="Decline"
						name="Decline"
						className="form-control py-3"
						placeholder="Give reason for the decline"
						value={reason}
						onChange={e => setReason(e.target.value)}
						style={{
							resize: "none",
							height: "10rem",
						}}
					></textarea>
				</div>
				<div className="d-flex w-100">
					<div className="btn-group w-50 mx-auto">
						<Buttons
							title={"approve"}
							css="btn-success2 btn-success text-capitalize py-3 w-50 my-4 mx-auto"
							width={"w-50"}
							loading={loading}
							onClick={handleSubmit("approve")}
						/>
						<Buttons
							title={"decline"}
							css="btn-danger2 btn-danger text-capitalize py-3 w-50 my-4 mx-auto"
							width={"w-50"}
							loading={loading2}
							onClick={handleSubmit("decline")}
						/>
					</div>
				</div>
			</ModalComponents>
		</div>
	);
};
