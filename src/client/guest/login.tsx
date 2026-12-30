import React, { useContext, useEffect, useState } from "react";
import { GlobalState } from "../store/Context";
import { useNavigate, Link } from "@/client/lib/router";
import { Buttons, EyeToggle } from "../utils";
import { DefaultAuthComponent } from "./register";
import { useSetupStatus } from "../lib/useSetupStatus";

const Login = () => {
	const { loginUser, auth } = useContext(GlobalState);
	const setupStatus = useSetupStatus();

	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);

	let [typePass, setTypePass] = useState<any>(false),
		init: any = {
			email: "",
			password: "",
		},
		[stateData, setStateData] = useState<any>(init),
		[loading, setLoading] = useState<any>(false),
		[submit, setSubmit] = useState<any>(false),
		navigate = useNavigate(),
		textChange =
			name =>
			({ target: { value } }: any) => {
				setStateData({ ...stateData, [name]: value });
			};

	let handleSubmit = async e => {
		e.preventDefault();
		// if (!stateData?.password || !stateData?.email) return;
		setLoading(true);
		await loginUser(stateData);
		setLoading(false);
		setSubmit(true);
	};

	useEffect(() => {
		if (submit && (auth?.isLoggedIn || auth?.isAuth || auth?.user)) {
			setSubmit(false);
			navigate("/dashboard");
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [submit, auth?.isLoggedIn, auth?.isAuth, auth?.user]);

	return (
		<DefaultAuthComponent nozoom>
			<>
				<h2 className="h3 text-capitalize text-center">Login</h2>
				<small className="mb-4 d-block text-center">
					Enjoy the things that you love!
				</small>
				<form className="mt-4">
					<div className="mb-3">
						<label htmlFor="email">Email</label>
						<input
							id="email"
							type="email"
							required
							name="email"
							className="form-control py-3"
							value={stateData.email}
							onChange={textChange("email")}
						/>
					</div>
					<div className="mb-3 show-hide2 show-hide position-relative">
						<label htmlFor="Password">Password</label>
						<input
							id="Password"
							type={typePass ? "text" : "password"}
							required
							name="password"
							className="form-control py-3"
							value={stateData.password}
							onChange={textChange("password")}
						/>
						<EyeToggle typePass={typePass} setTypePass={setTypePass} />
					</div>
					<p className="my-4 justify-content-end d-flex">
						<Link
							to={`/forget-password`}
							className="text-decoration-none fw-600 text-dark"
						>
							Forgot Password?
						</Link>{" "}
					</p>
					<Buttons
						onClick={handleSubmit}
						loading={loading}
						title={"sign in"}
						css="btn-primary1 text-capitalize py-3 w-100 my-4"
					/>
					<div className="d-flex py-5 flex-column">
						<p className="text-center">Don't have an account?</p>
						<Link
							to={`/register`}
							className="btn btn-outline-primary1 px-5 py-3 text-decoration-none fw-600 text-dark mx-auto"
						>
							Create Account
						</Link>{" "}
					</div>
					<p className="text-center">
						By continuing you accept our standard{" "}
						<a
							href="/terms"
							target="_blank"
							rel="noopener"
							className="textColor text-decoration-underline"
						>
							terms and conditions
						</a>{" "}
						and our{" "}
						<a
							href="/privacy"
							target="_blank"
							rel="noopener"
							className="textColor text-decoration-underline"
						>
							privacy policy
						</a>
						.
					</p>
					{setupStatus?.needed && (
						<p className="text-center">
							First time here?{" "}
							<Link to={`/setup`} className="textColor fw-600">
								Set up this site
							</Link>
						</p>
					)}
					<div className="d-flex justify-content-end py-3">
						<Link
							to={`/activate`}
							className="textColor text-decoration-none fw-600"
						>
							Activate account here
						</Link>{" "}
					</div>
				</form>
			</>
		</DefaultAuthComponent>
	);
};

export default Login;
