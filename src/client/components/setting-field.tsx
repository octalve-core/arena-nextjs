import React from "react";
import { ClipLoader } from "react-spinners";

/**
 * One setting with its own "update" button: a number, or a choice (Enabled/Disabled unless `arr` gives others).
 * The label and the control are tied by an id made from the setting's name. Every one of them used to carry the
 * same id ("Price"), so every label pointed at the first control on the page: clicking a label focused the wrong
 * field and a screen reader announced the wrong name.
 */
export const GenCheck = ({
	state,
	setState,
	type,
	loading,
	loadingType,
	label,
	handleSubmit,
	input,
	percentage,
	arr,
}: any) => {
	const id = `setting-${type}`;
	const busy = !!(loadingType === type && loading);
	return (
		<div className="mb-3 d-flex justify-content-center col-md-6">
			<div className="w-75 w75">
				<label
					htmlFor={id}
					className="mb-3 textColor2 text-capitalize fontReduce"
				>
					{label}
				</label>
				{input ? (
					<input
						id={id}
						type="number"
						name={type}
						className="form-control w-100 py-3 borderColor"
						placeholder={percentage ? "2%" : "2,000"}
						value={state}
						onChange={(e?) => setState(e.target.value)}
						min={0}
					/>
				) : (
					<select
						id={id}
						name={type}
						className="form-control w-100 py-3 borderColor form-select"
						value={state}
						onChange={(e?) => setState(e.target.value)}
					>
						<option value="">Select one</option>
						{arr ? (
							arr?.map((item, i) => (
								<option value={item?.value} key={i}>
									{item?.title}
								</option>
							))
						) : (
							<>
								<option value="enable">Enabled</option>
								<option value="disable">Disabled</option>
							</>
						)}
					</select>
				)}
				{/* the same button `Buttons` draws; written out so this file needs nothing that needs a browser to load */}
				<button
					type="button"
					disabled={busy}
					onClick={handleSubmit(type)}
					className="btn btn-primary1 text-capitalize py-3 w-75 w75 mx-auto my-4 d-flex align-items-center justify-content-center"
				>
					<span className={busy ? "me-2" : ""}>update</span>
					{busy && <ClipLoader color="white" size={16} />}
				</button>
			</div>
		</div>
	);
};
