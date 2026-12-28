import axios from "axios";
import React, { useEffect, useState } from "react";
import { useNavigate } from "@/client/lib/router";
import { toast } from "react-toastify";
import { Buttons } from "../utils";
import { VerifyMail } from "./forget-password";
import { DefaultAuthComponent } from "./register";

const Activate = () => {
	let [code, setCode] = useState<any>(""),
		[loading, setLoading] = useState<any>(false),
		[activate, setActivate] = useState<any>(false),
		navigate = useNavigate(),
		handleSubmit = async e => {
			e.preventDefault();
			if (!code) return;
			setLoading(true);
			try {
				var res = await axios.post("/api/v1/user/otp", { otp: code });

				toast.success(res.data.msg);
				setActivate(true);
				setLoading(false);
			} catch (err) {
				console.log({ err });
				let error = err.response?.data?.error;
				if (error) {
					error.forEach(error => toast.error(error.msg));
				}

				// the route's own limit answers with plain text; the handler's answers with the list shown above
				if (
					err?.response?.status === 429 &&
					typeof err.response.data === "string"
				)
					toast.error(err.response.data);
				setLoading(false);
			}
			setLoading(false);
		};

	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);

	useEffect(() => {
		if (activate) {
			setActivate(false);
			setCode("");
			return navigate("/login");
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [activate]);

	return (
		<DefaultAuthComponent nozoom>
			<>
				<h2 className="h3 text-capitalize">OTP</h2>
				<form>
					<VerifyMail
						code={code}
						setCode={setCode}
						text="confirm OTP"
						numInputs={5}
					/>
					<Buttons
						onClick={handleSubmit}
						loading={loading}
						css="btn btn-primary1 text-capitalize py-3 w-100 my-4"
						title="confirm OTP"
					/>
				</form>
			</>
		</DefaultAuthComponent>
	);
};

export default Activate;
