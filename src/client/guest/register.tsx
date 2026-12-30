import React, { useContext, useEffect, useState } from "react";
import { GlobalState } from "../store/Context";
import { useNavigate, Link, useSearchParams } from "@/client/lib/router";
import { Container } from "reactstrap";
import { Buttons, EyeToggle } from "../utils";
import { toast } from "react-toastify";
import { PASSWORD_RULE, passwordProblem } from "../../shared/password";

const Register = () => {
	const { registerUser, auth } = useContext(GlobalState);

	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);

	let [typePass, setTypePass] = useState<any>(false),
		[typePass2, setTypePass2] = useState<any>(false),
		init: any = {
			firstName: "",
			lastName: "",
			telephone: "",
			email: "",
			dateOfBirth: "",
			bvn: "",
			password: "",
			confirmPassword: "",
			referral: "",
		},
		[state, setState] = useState<any>(init),
		[loading, setLoading] = useState<any>(false),
		[terms, setTerms] = useState<any>(false),
		[submit, setSubmit] = useState<any>(false),
		navigate = useNavigate(),
		textChange =
			name =>
			({ target: { value } }: any) => {
				setState({ ...state, [name]: value });
			},
		[getSearch] = useSearchParams();

	useEffect(() => {
		if (getSearch?.get("referral"))
			setState({ ...state, referral: getSearch?.get("referral") });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [getSearch]);

	let handleSubmit = async e => {
		e.preventDefault();
		if (
			!state?.password ||
			!state?.email ||
			!state?.firstName ||
			!state?.lastName ||
			!state?.telephone ||
			!state?.bvn ||
			!state?.dateOfBirth
		)
			return toast.info("Please fill out all fields");
		if (state?.password !== state?.confirmPassword)
			return toast.error("Password do not match");

		const problem = passwordProblem(state?.password);
		if (problem) return toast.error(problem);

		if (
			!/^([0-2]\d|3[01])-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}$/.test(
				state?.dateOfBirth
			)
		)
			return toast.error(
				`Date of birth must be in proper format e.g date/month/year (DD/MMM/YYYY) 12-Jan-1999`
			);
		setLoading(true);
		await registerUser(state);
		setLoading(false);
		setSubmit(true);
	};

	useEffect(() => {
		if (submit && auth?.isRegistered) {
			navigate(auth?.regCase === "enable" ? "/activate" : "/login");
			setSubmit(false);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [submit, auth?.isRegistered, auth?.regCase]);

	return (
		<DefaultAuthComponent nozoom>
			<>
				<h2 className="h3 text-capitalize text-center">Create account</h2>
				<small className="mb-4 d-block text-center">
					Enjoy the things that you love!
				</small>
				<p className="text-center mb-4">
					As required by CBN for account verification, ensure all details are
					correctly filled and corresponds with your BVN registration details
					for quick verification. Thank You
				</p>

				<form className="mt-4" onSubmit={handleSubmit}>
					<div className="mb-3">
						<label htmlFor="firstName">First Name</label>
						<input
							id="firstName"
							type="text"
							required
							name="firstName"
							className="form-control py-3"
							value={state.firstName}
							onChange={textChange("firstName")}
						/>
					</div>
					<div className="mb-3">
						<label htmlFor="lastName">Last Name</label>
						<input
							id="lastName"
							type="text"
							required
							name="lastName"
							className="form-control py-3"
							value={state.lastName}
							onChange={textChange("lastName")}
						/>
					</div>
					<div className="mb-3">
						<label htmlFor="email">Email</label>
						<input
							id="email"
							type="email"
							required
							name="email"
							className="form-control py-3"
							value={state.email}
							onChange={textChange("email")}
						/>
					</div>
					<div className="mb-3">
						<label htmlFor="telephone">Phone number</label>
						<input
							id="telephone"
							type="tel"
							required
							name="telephone"
							className="form-control py-3"
							value={state.telephone}
							onChange={textChange("telephone")}
						/>
					</div>
					<div className="mb-3">
						<label htmlFor="dateOfBirth">Date Of Birth</label>
						<input
							id="dateOfBirth"
							type="text"
							required
							placeholder="e.g 11-Jan-1900"
							name="dateOfBirth"
							className="form-control py-3"
							value={state.dateOfBirth}
							onChange={textChange("dateOfBirth")}
						/>
					</div>
					<div className="mb-3">
						<label htmlFor="bvn">Bvn</label>
						<input
							id="bvn"
							type="tel"
							maxLength={11}
							required
							name="bvn"
							className="form-control py-3"
							value={state.bvn}
							onChange={textChange("bvn")}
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
							value={state.password}
							onChange={textChange("password")}
						/>
						<EyeToggle typePass={typePass} setTypePass={setTypePass} />
						<small>{PASSWORD_RULE}.</small>
					</div>
					<div className="mb-5 show-hide2 show-hide position-relative">
						<label htmlFor="ConfirmPassword">Confirm Password</label>
						<input
							id="ConfirmPassword"
							type={typePass2 ? "text" : "password"}
							required
							name="confirmPassword"
							className="form-control py-3"
							value={state.confirmPassword}
							onChange={textChange("confirmPassword")}
						/>
						<EyeToggle typePass={typePass2} setTypePass={setTypePass2} />
					</div>
					<div className="mb-3">
						<label htmlFor="referral">
							Referral Code <small className="text-muted">(optional)</small>
						</label>
						<input
							id="referral"
							type="tel"
							name="referral"
							className="form-control py-3"
							value={state.referral}
							onChange={textChange("referral")}
							readOnly={Boolean(getSearch?.get("referral"))}
						/>
					</div>

					<p className="text-center d-flex align-items-center">
						<input
							type="checkbox"
							name="terms"
							className="form-check-input form-check form-check-inline"
							value={terms}
							onChange={e => setTerms(e.target.checked)}
							id="accept-terms"
						/>{" "}
						<label htmlFor="accept-terms">
							{/* a new tab, so that a half-filled form is not lost */}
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
						</label>
					</p>
					<Buttons
						type="submit"
						loading={loading}
						disabled={!terms}
						title={"sign up"}
						css="btn-primary1 text-capitalize py-3 w-100 my-4"
					/>
					<p className="text-center">
						Already have an account?
						<Link to={`/login`} className="textColor ps-1 fw-600">
							Log in
						</Link>{" "}
					</p>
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

export default Register;

export const DefaultAuthComponent = ({ children, nozoom }: any) => {
	return (
		<div className="aboutScreen bg-[#ECEBF9] d-flex justify-content-center align-items-center py-md-5">
			<div
				data-aos={nozoom ? "" : "zoom-in"}
				className="m-auto shadow px-3 py-5 rounded20 shadow2 w-100 bg-white"
				style={{
					maxWidth: "500px",
				}}
			>
				<Container className="px-lg-5 px-3">{children}</Container>
			</div>
		</div>
	);
};
