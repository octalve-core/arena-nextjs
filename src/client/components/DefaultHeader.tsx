import { memo, useContext, useEffect, useId, useState } from "react";
import { IconButton } from "./icon-button";
import { BiArrowBack } from "react-icons/bi";
import { Link, useLocation, useNavigate, useParams } from "@/client/lib/router";
import { GlobalState } from "../store/Context";
const user = "/Assets/avatar3.png";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { isEmployee, staffRoleLabel } from "@/shared/staff";

const DefaultHeader = () => {
	const { auth, stateName } = useContext(GlobalState);
	const [salutation, setSalutation] = useState<any>("");
	let navigate = useNavigate(),
		param = useLocation();
	useEffect(() => {
		const date = new Date();
		const hrs = date.getHours();
		if (hrs < 12) {
			setSalutation("Good Morning");
		} else if (hrs >= 12 && hrs <= 17) {
			setSalutation("Good Afternoon");
		} else if (hrs >= 17 && hrs <= 24) {
			setSalutation("Good Evening");
		}
	}, []);
	return (
		<section className="border-bottom bg-white">
			<div className="pe-md-5 px-2 ps-md-3 d-flex align-items-center barFont justify-content-between defaultHead">
				<div className="w-100 d-flex align-items-center ps-md-auto ps-4">
					{param.pathname === "/dashboard" ? (
						<></>
					) : (
						<IconButton
							label="Previous page"
							className="ms-2 ms-md-5"
							onClick={() => navigate(-1)}
						>
							<BiArrowBack aria-hidden="true" />
						</IconButton>
					)}
					<div className="">
						{param.pathname === "/dashboard" ? (
							<small className="ms-2 text-uppercase fw-5">
								{isEmployee(auth?.user)
									? staffRoleLabel(auth?.user?.staffRole)
									: auth?.user?.privilege === "agent"
										? "admin"
										: auth?.user?.privilege}
							</small>
						) : (
							<h2 className="h3 ms-2 text-capitalize my-0 fontReduceBig Lexend">
								{stateName || param.pathname.split("/")[1]}
							</h2>
						)}

						{param.pathname === "/dashboard" && (
							<h2 className="h3 ms-2 fs-5 fw-bold text-capitalize my-0">
								{salutation +
									", " +
									auth?.user?.firstName +
									" " +
									auth?.user?.lastName}
							</h2>
						)}
					</div>
				</div>
				<header className="d-flex align-items-center my-auto justify-content-end container">
					<Link
						className="text-dark text-decoration-none d-flex align-items-center"
						to="/settings"
					>
						<img
							src={auth?.user?.avatar?.url || user}
							alt={`${auth?.user?.fullname} `}
							style={{
								height: "3.5rem",
								width: "3.5rem",
								objectFit: "cover",
								objectPosition: "center 15%",
							}}
							className="rounded-circle img-fluid mx-md-3"
						/>
					</Link>
				</header>
			</div>
		</section>
	);
};

export default DefaultHeader;

export const TabHeader = ({ title, subtitle }: any) => {
	let { page } = useParams();
	return (
		<>
			<h3 className="text-capitalize lexendFont">{title ? title : page}</h3>
			<p className="text-capitalize">
				{subtitle
					? subtitle
					: `Lorem ipsum, dolor sit amet consectetur adipisicing elit. Dicta,
				impedit.`}
			</p>
		</>
	);
};

/**
 * A dialog's data is cleared the moment it is closed, but it takes a while to fade out. Until it is gone it goes
 * on saying what it said: "Pending" used to turn into "Success" (ISS-0089).
 */
const UntilGone = memo(
	({ children }: { isOpen: boolean; children: React.ReactNode }) => children,
	(_, next) => !next.isOpen
);
UntilGone.displayName = "UntilGone";

export const ModalComponents = ({
	isOpen,
	toggle,
	title,
	children,
	back,
	size,
	borderNone,
	success,
}: any) => {
	const titleId = useId();
	useEffect(() => {
		if (isOpen) {
			document.body.style.overflow = "hidden";
		}
		return () => {
			document.body.style.overflow = "unset";
		};
	}, [isOpen]);
	return (
		<Modal isOpen={isOpen} centered scrollable size={size} labelledBy={titleId}>
			<UntilGone isOpen={Boolean(isOpen)}>
				<ModalHeader
					tag="h2"
					toggle={toggle}
					className={`${borderNone ? borderNone : ""} ${
						success ? success : ""
					} text-capitalize Lexend textColor2`}
				>
					{back && (
						<IconButton label="Go back" onClick={back} className="me-3">
							<BiArrowBack aria-hidden="true" />
						</IconButton>
					)}
					<span id={titleId} className="fontInherit">
						{title}
					</span>
				</ModalHeader>
				<ModalBody>{children}</ModalBody>
			</UntilGone>
		</Modal>
	);
};
