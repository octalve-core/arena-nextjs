import React, { useEffect } from "react";
import { Container } from "reactstrap";
import { Link } from "@/client/lib/router";

/** The brand this site is run as. Several share the code, so nothing about one of them is written into the texts. */
export const businessName =
	process.env.NEXT_PUBLIC_AGENT_NAME || "this service";

/** How to reach the business: what is not set is left out, and the contact page is always there. */
export const Contacts = () => {
	const email = process.env.NEXT_PUBLIC_AGENT_EMAIL,
		telephone = process.env.NEXT_PUBLIC_AGENT_TELEPHONE,
		address = process.env.NEXT_PUBLIC_AGENT_ADDRESS;
	return (
		<ul>
			<li>
				The <Link to="/contact">contact page</Link>
			</li>
			{email && (
				<li>
					E-mail: <a href={`mailto:${email}`}>{email}</a>
				</li>
			)}
			{telephone && (
				<li>
					Telephone: <a href={`tel:${telephone}`}>{telephone}</a>
				</li>
			)}
			{address && <li>Address: {address}</li>}
		</ul>
	);
};

/** The terms and the privacy policy (ISS-0087). */
export const LegalPage = ({ title, updated, children }: any) => {
	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);
	return (
		<Container className="py-4 py-md-5">
			<div className="mx-auto legalText">
				<h2 className="textColor Lexend">{title}</h2>
				{/* a draft until the owner or a lawyer has approved the text: then this line goes */}
				<p>
					<strong>Draft, awaiting approval.</strong> Last changed {updated}.
				</p>
				{children}
			</div>
		</Container>
	);
};
