import React, { useContext, useEffect, useState } from "react";
import { IconButton } from "./icon-button";
import { mayCall } from "@/shared/staff";
import { GlobalState } from "../store/Context";
import { Container } from "reactstrap";
import { ModalComponents } from "./DefaultHeader";
import { Buttons, EmptyComponent } from "../utils";
import { BiEditAlt, BiTrashAlt } from "react-icons/bi";

const MainFaqs = () => {
	const { auth } = useContext(GlobalState);
	const mayEdit =
		auth?.user?.privilege === "agent" && mayCall(auth?.user, "PUT /faqs/");
	let { setStateName, faqs, manageFaqs } = useContext(GlobalState),
		[isOpen, setIsOpen] = useState<any>(false),
		[datum, setDatum] = useState<any>(null),
		toggle = () => {
			if (isOpen) if (datum) setDatum(false);
			setIsOpen(!isOpen);
		},
		[loading, setLoading] = useState<any>(null),
		[state, setState] = useState<any>(null);

	useEffect(() => {
		if (datum) setIsOpen(true);
	}, [datum]);

	useEffect(() => {
		setState(faqs?.data);
	}, [faqs?.data]);

	useEffect(() => {
		setStateName("FAQs");
		manageFaqs("get");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	return (
		<>
			<div className="bg-white aboutScreen">
				<Container className="py-5">
					{mayEdit && (
						<Buttons
							title={"add faq"}
							css="btn-primary1 text-capitalize py-3 px-4 px-lg-5"
							width={"w-25 w25"}
							onClick={toggle}
							style={{ borderRadius: "30px" }}
						/>
					)}
					<div className="py-3">
						{state?.length === 0 ? (
							<EmptyComponent />
						) : (
							state?.map((item, i) => (
								<div className="py-3" key={i}>
									<details className="rounded p-3">
										<summary>{item?.summary}</summary>
										<div className="d-flex flex-column">
											<pre className="noScroll">{item?.details}</pre>
											{mayEdit && (
												<div className="d-flex align-items-center ms-auto">
													{loading !== item?._id && (
														<>
															<IconButton
																label="Edit FAQ"
																onClick={() => setDatum(item)}
															>
																<BiEditAlt
																	size={20}
																	color="blue"
																	aria-hidden="true"
																/>
															</IconButton>
															<IconButton
																label="Delete FAQ"
																onClick={async () => {
																	if (
																		window.confirm("Do you want to delete this")
																	) {
																		setLoading(item?._id);
																		await manageFaqs("delete", item);
																		setLoading(false);
																	}
																}}
															>
																<BiTrashAlt
																	size={20}
																	color="red"
																	aria-hidden="true"
																/>
															</IconButton>
														</>
													)}
												</div>
											)}
										</div>
									</details>
								</div>
							))
						)}
					</div>
				</Container>
			</div>
			<AddNewFaq isOpen={isOpen} toggle={toggle} datum={datum} />
		</>
	);
};

export default MainFaqs;

let AddNewFaq = ({ isOpen, toggle, datum }: any) => {
	let { faqs, manageFaqs } = useContext(GlobalState);

	let init: any = { details: "", summary: "" },
		[loading, setLoading] = useState<any>(false),
		[submit, setSubmit] = useState<any>(false),
		[state, setState] = useState<any>(init),
		handleSubmit = async (e?) => {
			if (e) e.preventDefault();
			if (!state?.details && !state?.summary) return;
			setLoading(true);
			await manageFaqs(datum ? "put" : "post", state);
			setLoading(false);
			setSubmit(true);
		};

	useEffect(() => {
		if (datum) setState(datum);
	}, [datum]);

	useEffect(() => {
		if (submit && faqs?.isAdded) {
			setSubmit(false);
			setState(init);
			toggle();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [submit, faqs?.isDeleted, faqs?.isAdded]);

	return (
		<>
			<ModalComponents
				isOpen={isOpen}
				back={toggle}
				title={datum ? `Edit faq` : `Add faq`}
			>
				<div>
					<div className="mb-3">
						<label htmlFor="faq-summary">Title</label>
						<input
							id="faq-summary"
							type="text"
							className="py-3 form-control"
							value={state?.summary}
							onChange={(e?) => setState({ ...state, summary: e.target.value })}
						/>
					</div>
				</div>
				<div>
					<div className="mb-3">
						<label htmlFor="faq-details">Explanation</label>
						<textarea
							id="faq-details"
							style={{
								resize: "none",
								height: "10rem",
							}}
							className="py-3 form-control"
							value={state?.details}
							onChange={(e?) => setState({ ...state, details: e.target.value })}
						/>
					</div>
					<Buttons
						title={datum ? "update" : "add"}
						css="btn-primary1 text-capitalize py-3 px-4 px-lg-5 mx-auto"
						width={"w-50 w50"}
						onClick={handleSubmit}
						loading={loading}
						style={{ borderRadius: "30px" }}
					/>
				</div>
			</ModalComponents>
		</>
	);
};
