import React, { useContext, useState, useEffect, useMemo } from "react";
import { hasDashboardLayout, pageHeading } from "./layout";
import AppLogo from "../components/app-logo";
import { useLocation } from "@/client/lib/router";
import { ToastContainer } from "react-toastify";
import {
	Header,
	Sidebar,
	DefaultHeader,
	Footer,
	SideHeader,
	ModalComponents,
} from "../components";
import { GlobalState } from "../store/Context";
import { priorityNotices } from "../lib/notices";
import PageRender from "./PageRender";
const gif = "/Assets/59945-success-confetti.gif";
const gif2 = "/Assets/icons8-cancel.gif";
import moment from "moment";
import { Fragment } from "react";
import { FaWhatsapp } from "react-icons/fa";
import { HiOutlineEnvelope } from "react-icons/hi2";
import { BsInstagram, BsTwitter } from "react-icons/bs";
import { FaFacebookF } from "react-icons/fa";

import Home from "../guest/home";
import ToDashboard from "./ToDashboard";
import HomeThree from "../guest/home-three";

// import HomeFive from "../guest/home-five";
// import HomeSix from "../guest/home-six";
// import HomeSeven from "../guest/home-seven";

const Routers = () => {
	const location = useLocation();
	const {
		auth,
		success,
		restoreMsg,
		errors,
		clearErrors,
		notifications,
		manageNotify,
	} = useContext(GlobalState);

	const pathSegments = location.pathname.split("/").filter(Boolean);
	const isHomePath = pathSegments.length === 0;
	const showDashboardLayout = hasDashboardLayout(
		location.pathname,
		!!auth?.user
	);

	// The "Be informed" pop-up: the signed-in person's unseen priority notifications, five seconds after they
	// arrive. Everything is tied to WHO is signed in: the list is derived from the store (so it is empty once
	// nobody is), and "shown" and "dismissed" remember the person they were for. It used to live in state that
	// survived signing out, so the next person on the same tab could see the last person's notices, or never
	// be shown their own (ISS-0034).
	const userId = auth?.user?._id ? String(auth.user._id) : "";
	const notifyList = useMemo(
		() => priorityNotices(notifications?.incoming, userId),
		[notifications?.incoming, userId]
	);
	const [shownFor, setShownFor] = useState<string>("");
	const [dismissedFor, setDismissedFor] = useState<string>("");
	const pending = notifyList.length > 0;

	useEffect(() => {
		if (!userId) {
			setShownFor("");
			setDismissedFor("");
			return;
		}
		if (!pending || dismissedFor === userId) return;
		const timer = setTimeout(() => setShownFor(userId), 5000);
		return () => clearTimeout(timer);
	}, [userId, pending, dismissedFor]);

	const isOpen = !!userId && shownFor === userId && pending;

	let markAsNotified = async () => {
		setDismissedFor(userId);
		setShownFor("");
		for (const item of notifyList) await manageNotify(null, item?._id, "prior");
	};

	return (
		<>
			<ToastContainer autoClose={7000} pauseOnHover closeOnClick />
			{showDashboardLayout ? (
				<>
					<Sidebar />
					<SideHeader noLogo />
				</>
			) : ["DataArena"]?.includes(process.env.NEXT_PUBLIC_AGENT_NAME) ||
			  ["DataArena"]?.includes(process.env.NEXT_PUBLIC_PROVIDER_NAME) ? (
				// This deployment has no site header, so every public page except the landing page (which has its
				// own) was a dead end: no way back. A logo that links home is the smallest fix.
				isHomePath ? (
					<></>
				) : (
					<header className="container py-3">
						<AppLogo height="30px" />
					</header>
				)
			) : (
				<Header />
				// ""
			)}
			<main id="main-content" className={showDashboardLayout ? "home" : ""}>
				<h1 className="visually-hidden">{pageHeading(location.pathname)}</h1>
				{showDashboardLayout ? <DefaultHeader /> : <></>}
				{isHomePath ? (
					auth?.user?.privilege === "agent" ? (
						<ToDashboard />
					) : ["Spike Mobile"]?.includes(
							process.env.NEXT_PUBLIC_PROVIDER_NAME
					  ) || ["DataArena"]?.includes(process.env.NEXT_PUBLIC_AGENT_NAME) ? (
						<HomeThree />
					) : (
						<Home />
					)
				) : pathSegments.length <= 3 ? (
					<PageRender />
				) : null}
			</main>
			{auth?.user ||
			["DataArena"]?.includes(process.env.NEXT_PUBLIC_AGENT_NAME) ||
			["Spike Mobile"]?.includes(process.env.NEXT_PUBLIC_PROVIDER_NAME) ? (
				<></>
			) : (
				<Footer />
				// ""
			)}
			<ModalComponents
				isOpen={success?.msg ? true : false}
				title={success?.pending ? "Pending" : "Success"}
				size={"sm"}
				success="text-success text-succcess2"
				borderNone={"borderNone"}
				toggle={() => restoreMsg()}
			>
				<div className="downH2 d-flex flex-column">
					{!success?.pending && (
						<div className="mx-auto">
							<img src={gif} alt="Gif" className="img-fluid" />
						</div>
					)}
					<p className="fw-bold Lexend text-center w-100">{success?.msg}</p>
					<button
						onClick={() => restoreMsg()}
						className="btn btn-success2 py-2 py-md-3 text-capitalize mx-auto my-3 px-3 px-md-5"
					>
						close
					</button>
				</div>
			</ModalComponents>
			<ModalComponents
				isOpen={errors?.error?.error?.length > 0}
				title="Error"
				size={"sm"}
				success="text-danger text-danger2"
				borderNone={"borderNone"}
				toggle={() => clearErrors()}
			>
				<div className="downH2 d-flex flex-column">
					<div className="mx-auto mb-3">
						<img src={gif2} alt="Gif" className="img-fluid" />
					</div>
					{errors?.error?.error?.map((item, i) => (
						<p key={i} className="fw-bold Lexend text-center w-100">
							<span className="fontInherit me-2">{i > 0 && <>{i + 1}.</>}</span>{" "}
							{item?.msg}
						</p>
					))}
					<button
						onClick={() => clearErrors()}
						className="btn btn-primary1 py-2 py-md-3 text-capitalize mx-auto my-3 px-3 px-md-5"
					>
						close
					</button>
				</div>
			</ModalComponents>
			<ModalComponents
				isOpen={isOpen}
				title="Be informed"
				size={"sm"}
				borderNone={"borderNone"}
				toggle={() => {
					markAsNotified();
				}}
			>
				<div className="downH2 d-flex flex-column">
					{notifyList?.map((item, i) => (
						<Fragment key={i}>
							<p className="fw-bold Lexend text-center w-100 my-0">
								<span className="fontInherit me-2">
									{i > 0 && <>{i + 1}.</>}
								</span>{" "}
								{item?.message}
							</p>
							<small className="d-block ms-auto Lexend mb-3">
								{moment(item?.createdAt).diff(moment(), "years") < 0
									? moment(item?.createdAt).format("DD/MM/YYYY hh:mm A")
									: moment(item?.createdAt).diff(moment(), "months") < 0
										? moment(item?.createdAt).format("DD/MM hh:mm A")
										: moment(item?.createdAt).diff(moment(), "days") < 0
											? moment(item?.createdAt).format("DD/MM hh:mm A")
											: moment(item?.createdAt).format("hh:mm A")}
							</small>
						</Fragment>
					))}
					<button
						onClick={() => {
							markAsNotified();
						}}
						className="btn btn-primary1 py-2 py-md-3 text-capitalize mx-auto my-3 px-3 px-md-5"
					>
						close
					</button>
				</div>
			</ModalComponents>
			{auth?.isAuth && (
				<div className="position-relative">
					<div
						className="position-absolute"
						style={{
							bottom: "2rem",
							right: "2rem",
						}}
					>
						{process.env.NEXT_PUBLIC_AGENT_TWITTER && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#3199b7",
								}}
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={process.env.NEXT_PUBLIC_AGENT_TWITTER}
								target={"_blank"}
								title="Contact admin through Twitter"
								rel={"noreferrer"}
							>
								<BsTwitter size={24} />
							</a>
						)}
						{process.env.NEXT_PUBLIC_AGENT_INSTAGRAM && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#ff476b",
								}}
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={process.env.NEXT_PUBLIC_AGENT_INSTAGRAM}
								target={"_blank"}
								title="Contact admin through Instagram"
								rel={"noreferrer"}
							>
								<BsInstagram size={24} />
							</a>
						)}
						{process.env.NEXT_PUBLIC_AGENT_FACEBOOK && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#1a10c5",
								}}
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={process.env.NEXT_PUBLIC_AGENT_FACEBOOK}
								target={"_blank"}
								title="Contact admin through Facebook"
								rel={"noreferrer"}
							>
								<FaFacebookF size={24} />
							</a>
						)}
						{process.env.NEXT_PUBLIC_AGENT_WHATSAPP_GROUP && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#20c997",
								}}
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={process.env.NEXT_PUBLIC_AGENT_WHATSAPP_GROUP}
								target={"_blank"}
								title="Join WhatsApp Group"
								rel={"noreferrer"}
							>
								<FaWhatsapp size={24} />
							</a>
						)}
						{process.env.NEXT_PUBLIC_AGENT_WHATSAPP && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#20c997",
								}}
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={process.env.NEXT_PUBLIC_AGENT_WHATSAPP}
								target={"_blank"}
								title="Contact admin through WhatsApp"
								rel={"noreferrer"}
							>
								<FaWhatsapp size={24} />
							</a>
						)}
						{process.env.NEXT_PUBLIC_AGENT_EMAIL && (
							<a
								style={{
									height: "3rem",
									width: "3rem",
									background: "#d63384",
								}}
								title="Contact admin through email"
								className="d-flex justify-content-center align-items-center bg-select-2 my-2  rounded-circle text-decoration-none text-capitalize text-white"
								href={`mailto:${process.env.NEXT_PUBLIC_AGENT_EMAIL}`}
								target={"_blank"}
								rel={"noreferrer"}
							>
								<HiOutlineEnvelope size={24} />
							</a>
						)}
					</div>
				</div>
			)}
		</>
	);
};

export default Routers;
