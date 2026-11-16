import React from "react";

/**
 * A button that only shows an icon. The icon is hidden from assistive technology and the button carries the
 * name, so a keyboard or screen-reader user can find and press it (a bare clickable <svg> has neither a role nor
 * a name, and cannot be reached with the Tab key).
 */
export const IconButton = ({
	label,
	onClick,
	className = "",
	children,
}: {
	label: string;
	onClick?: (e?: React.MouseEvent) => void;
	className?: string;
	children: React.ReactNode;
}) => (
	<button
		type="button"
		aria-label={label}
		title={label}
		onClick={onClick}
		className={`btn p-0 border-0 bg-transparent lh-1 myCursor ${className}`}
	>
		{children}
	</button>
);
