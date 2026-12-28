import React, { useEffect, useContext, useState } from "react";
import { useLocation, Link, useNavigate } from "@/client/lib/router";
import { GlobalState } from "../store/Context";
import { Navbar, Collapse, Nav, NavItem } from "reactstrap";
import { FaTimes, FaBars } from "react-icons/fa";
import { IconButton } from "./icon-button";

const Header = () => {
	const { headerList } = useContext(GlobalState);
	let location = useLocation(),
		[isOpen, setIsOpen] = useState<any>(false),
		[isShadow, setIsShadow] = useState<any>(false),
		toggle = () => {
			setIsOpen(!isOpen);
		},
		navigate = useNavigate();

	// useEffect(() => {
	// 	document.title = CapitalizeFirst(
	// 		`${process.env.NEXT_PUBLIC_AGENT_NAME} ${location.pathname
	// 			.split("/")
	// 			.join(" ")
	// 			.substring(1)}`
	// 	);
	// }, [location.pathname]);

	let handleScroll = () => {
		window.onscroll = () => {
			if (window.scrollY > 100) setIsShadow(true);
			else setIsShadow(false);
		};
	};

	useEffect(() => {
		handleScroll();
	}, []);
	let classCss = (list?) =>
		`menuItem text-decoration-none ${
			location.pathname.length > 1 &&
			list.url.length > 1 &&
			location.pathname.includes(list.url)
				? "fw-bold headerActive"
				: location.pathname.length === 1 && list.url.length === 1
					? "fw-bold headerActive"
					: "text-dark"
		} text-capitalize hug`;

	return (
		<Navbar
			expand="md"
			sticky="top"
			className={`container-fluid px-3 px-lg-5 header bg-white headerScroll py-lg-4 py-1 w-100 ${
				isShadow ? "shadow" : ""
			}`}
			light
		>
			<Link
				to="/"
				className="text-decoration-none text-dark d-flex align-items-center"
			>
				<img
					src={process.env.NEXT_PUBLIC_IMAGE_URL}
					alt={`logo ${process.env.NEXT_PUBLIC_AGENT_NAME}`}
					className="logo logo-height logo2 me-1 rounded10"
				/>
			</Link>
			<IconButton
				label={isOpen ? "Close the menu" : "Open the menu"}
				onClick={toggle}
				className="navbar-close rounded d-lg-none textColor2"
			>
				{isOpen ? (
					<FaTimes color="white" aria-hidden="true" />
				) : (
					<FaBars color="white" aria-hidden="true" />
				)}
			</IconButton>
			<Collapse isOpen={isOpen} navbar>
				<Nav className="mx-auto d-flex align-items-center" navbar>
					{headerList.map((list, index) => (
						<NavItem key={index} className="mx-2 mx-lg-3 my-2 my-lg-auto">
							{list.type === "button" ? (
								<button
									type="button"
									onClick={() => {
										navigate("/login");
										if (isOpen) setIsOpen(false);
									}}
									className={`btn p-0 border-0 ${classCss(list)}`}
								>
									{list.name}
								</button>
							) : (
								<Link
									to={list.url}
									onClick={() => (isOpen ? setIsOpen(false) : null)}
									className={classCss(list)}
								>
									{list.name}
								</Link>
							)}
						</NavItem>
					))}
				</Nav>
				<div className="d-flex align-items-center justify-content-center me-lg-0">
					<NavItem className="myCursor list-unstyled me-lg-4 me-2">
						<Link
							to={"/login"}
							onClick={() => (isOpen ? setIsOpen(false) : null)}
							className="text-decoration-none btn btn-primary1 text-capitalize px-4 py-3 hug"
						>
							Register
						</Link>
					</NavItem>
				</div>
			</Collapse>
		</Navbar>
	);
};

export default Header;

export let CapitalizeFirst = (text?) => {
	return text.replace(/\b\w/g, m => {
		return m.toUpperCase();
	});
};
