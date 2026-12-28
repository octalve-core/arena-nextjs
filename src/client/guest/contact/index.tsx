import React, { useState, useEffect } from "react";
import { Container } from "reactstrap";
import { Buttons, MiddleHeader } from "../../utils";
const contactImg = "/Assets/Contact-Us-(1).png";
import { socials } from "../../components/Footer";
const contactImg2 = "/Assets/Contact_Us.png";
import { toast } from "react-toastify";
import axios from "axios";

const ServicesManagement = () => {
	useEffect(() => {
		window.scrollTo(0, 0);
	}, []);
	let init: any = {
			fullname: "",
			email: "",
			telephone: "",
			subject: "",
			message: "",
			header: "Get A Quote",
		},
		[stateData, setStateData] = useState<any>(init);

	let [loading, setLoading] = useState<any>(false);

	let handleSubmit = async e => {
		e.preventDefault();
		if (!stateData.fullname || !stateData.email || !stateData.message) {
			return toast.warn("Please fill out your name, email and the message");
		}
		setLoading(true);
		try {
			let res = await axios.post("/api/v1/feedback", { ...stateData });
			toast.success(res.data.msg, { autoClose: 5000 });
			setLoading(false);
			setStateData(init);
		} catch (err) {
			let error = err.response?.data?.error;
			if (error) {
				error.forEach(error => toast.error(error.msg));
			}
			setLoading(false);
		}
	};

	let textChange =
		name =>
		({ target: { value } }: any) => {
			setStateData({ ...stateData, [name]: value });
		};
	return (
		<div className="aboutScreen">
			<Container>
				<MiddleHeader text={"contact us"} css2="j" />
				<div className="d-grid py-md-5 py-3 pt-0 blogGrid">
					<div
						className="py-md-5 py-3 pt-0 d-flex flex-column"
						data-aos="fade-right"
					>
						<p data-aos="zoom-in" data-aos-delay="1000" className="fontReduce">
							Our well-trained customer support agents are always available 24/7
							to help you resolve any issues. We provide multiple channels of
							communication to ensure that you can easily reach us and receive
							prompt assistance.
						</p>
						<ul className="list-group border-0 list-group-horizontal">
							{socials.map((item, index) =>
								item?.url ? (
									<li
										key={index}
										className="list-group-item border-0 bg-transparent text-white d-flex align-items-center"
									>
										<a
											className="textColor text-decoration-none fontReduceMaxhead"
											target={item?.type === "mail" ? "" : "_blank"}
											rel={item?.type === "mail" ? "" : "noreferrer"}
											href={
												item?.url
													? item?.url && item?.type === "mail"
														? `mailto:${item?.url}`
														: item?.url
													: "#"
											}
										>
											{item?.icon}
										</a>
									</li>
								) : (
									""
								)
							)}
						</ul>
					</div>
					<img
						src={contactImg}
						alt="Bg"
						className="img-fluild rounded aboutImg mx-auto h-100 w-100"
						data-aos="fade-left"
					/>
				</div>
				<div
					className="contactBg"
					style={{
						background: `url(${contactImg2})`,
					}}
				>
					<div className="row mx-0 col-md-8 g-5 pb-5">
						<div className="col-md-6">
							<label htmlFor="Name" className="textColor2">
								Name
							</label>
							<input
								id="Name"
								type="text"
								className="form-control borderColor bg-transparent py-3"
								placeholder="Name"
								value={stateData?.fullname}
								onChange={textChange("fullname")}
							/>
						</div>
						<div className="col-md-6">
							<label htmlFor="Email" className="textColor2">
								Email
							</label>
							<input
								id="Email"
								type="email"
								className="form-control borderColor bg-transparent py-3"
								placeholder="Email"
								value={stateData?.email}
								onChange={textChange("email")}
							/>
						</div>
						<div className="col-md-8">
							<label htmlFor="Message" className="textColor2">
								Message
							</label>
							<textarea
								id="Message"
								style={{
									resize: "none",
									height: "12rem",
								}}
								className="form-control borderColor bg-transparent py-3"
								placeholder="Message"
								value={stateData?.message}
								onChange={textChange("message")}
							/>
						</div>
						<div className="col-md-6 col-8">
							<Buttons
								css={
									"text-decoration-none btn btn-primary1 text-capitalize px-5 py-4 hug w-100"
								}
								title={"Send"}
								loading={loading}
								onClick={handleSubmit}
							/>
						</div>
					</div>
				</div>
			</Container>
		</div>
	);
};

export default ServicesManagement;
