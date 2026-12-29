import React from "react";

/** The number of a row, as the button that opens it: how the keyboard does what a click on the row does (ISS-0093). */
export const RowButton = ({
	number,
	label,
	onClick,
}: {
	number: number;
	/** What pressing it does, for a screen reader: "show transaction T1". */
	label: string;
	onClick: () => void;
}) => (
	<button
		type="button"
		aria-label={`${number}: ${label}`}
		onClick={onClick}
		// the margin is room for the focus ring, which the cell would cut off
		className="btn p-0 my-1 border-0 bg-transparent fontInherit"
	>
		{number}
	</button>
);
