import React, { useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { Link } from "@/client/lib/router";
import { useSetupStatus } from "../lib/useSetupStatus";
import { Buttons } from "../utils";
import { DefaultAuthComponent } from "./register";

/**
 * First-run setup (ADR 0012): creates the site's first agent (the admin). Only offered while no agent exists.
 * An activation PIN is e-mailed to the address given; entering it on /activate completes the account, and a
 * generated password is e-mailed after that.
 */
const Setup = () => {
	const status = useSetupStatus();
	const init = {
		firstName: "",
		lastName: "",
		email: "",
		telephone: "",
		setupToken: "",
	};
	const [stateData, setStateData] = useState<any>(init),
		[loading, setLoading] = useState<any>(false),
		[done, setDone] = useState<any>(false),
		textChange =
			name =>
			({ target: { value } }: any) =>
				setStateData({ ...stateData, [name]: value });

	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);

	const handleSubmit = async e => {
		e.preventDefault();
		setLoading(true);
		try {
			const res = await axios.post("/api/v1/setup", stateData);
			toast.success(res.data?.msg || "Setup started");
			setDone(true);
		} catch (err: any) {
			const error = err?.response?.data?.error;
			if (error) error.forEach(item => toast.error(item.msg));
			else toast.error(err?.message || "Setup failed");
		}
		setLoading(false);
	};

	const field = (name: string, label: string, type = "text") => (
		<div className="mb-3">
			<label htmlFor={name}>{label}</label>
			<input
				id={name}
				type={type}
				required
				name={name}
				className="form-control py-3"
				value={stateData[name]}
				onChange={textChange(name)}
			/>
		</div>
	);

	return (
		<DefaultAuthComponent nozoom>
			<>
				<h2 className="h3 text-capitalize text-center">Set up your site</h2>

				{!status && <p className="text-center mt-4">Checking this site...</p>}

				{status && !status.needed && !done && (
					<div className="text-center mt-4">
						<p>This site is already set up.</p>
						<Link
							to="/login"
							className="btn btn-primary1 px-5 py-3 text-decoration-none"
						>
							Go to login
						</Link>
					</div>
				)}

				{status && status.needed && status.access === "disabled" && (
					<p className="text-center mt-4" role="alert">
						{status.reason === "token-too-short"
							? "Setup is disabled: SETUP_TOKEN must be at least 12 characters."
							: "Setup is disabled on this server. Set SETUP_TOKEN in the server environment, then reload this page."}
					</p>
				)}

				{done && (
					<div className="text-center mt-4">
						<p>
							Check the email you entered for a 5-digit activation PIN, then
							enter it to finish creating your account. Your login details
							arrive by email after that.
						</p>
						<Link
							to="/activate"
							className="btn btn-primary1 px-5 py-3 text-decoration-none"
						>
							Enter activation PIN
						</Link>
					</div>
				)}

				{status && status.needed && status.access !== "disabled" && !done && (
					<>
						<small className="mb-4 d-block text-center">
							Create the first agent account: the owner of this site.
						</small>
						<form className="mt-4" onSubmit={handleSubmit}>
							{field("firstName", "First name")}
							{field("lastName", "Last name")}
							{field("email", "Email", "email")}
							{field("telephone", "Telephone", "tel")}
							{status.access === "token" &&
								field("setupToken", "Setup token", "password")}
							<Buttons
								type="submit"
								loading={loading}
								title="create agent account"
								css="btn-primary1 text-capitalize py-3 w-100 my-4"
							/>
						</form>
					</>
				)}
			</>
		</DefaultAuthComponent>
	);
};

export default Setup;
