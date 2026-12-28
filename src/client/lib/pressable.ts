import type { KeyboardEvent, MouseEvent } from "react";

/**
 * For a row or tile that is one big button and holds no other control: Tab reaches it, and Enter or Space does what a
 * click does (ISS-0093). Use a real `<button>` where the content allows it; a row of columns does not.
 */
export const pressable = (onPress: () => void) => ({
	role: "button",
	tabIndex: 0,
	onClick: () => onPress(),
	onKeyDown: (e: KeyboardEvent) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault(); // Space would scroll the page
		onPress();
	},
});

const OWN_CLICK = "button, a, input, select, label, [data-no-press]";

/**
 * For a row that also holds a checkbox or buttons, which a button cannot contain: a click anywhere else on the row
 * counts. Put a `RowButton` in the row as well, for the keyboard.
 */
export const rowPress = (onPress: () => void) => ({
	onClick: (e: MouseEvent) => {
		if (!(e.target as Element).closest(OWN_CLICK)) onPress();
	},
});
