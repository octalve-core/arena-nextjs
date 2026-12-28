import React from "react";
import { Link as ScrollTo } from "react-scroll";

/** `Link` of react-scroll with an address: without one, a browser does not let the Tab key stop at it (ISS-0093). */
export const Link = (props: any) => (
	<ScrollTo href={`#${props.to}`} {...props} />
);
