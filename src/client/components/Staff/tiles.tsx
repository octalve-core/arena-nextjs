import React from "react";
import { Link } from "@/client/lib/router";

// every pair is readable along the whole gradient (WCAG AA)
const COLOURS = [
	{ background: "linear-gradient(90deg, #287E97, #144468)", color: "#fff" },
	{ background: "linear-gradient(90deg, #CC0CD0, #880EC2)", color: "#fff" },
	{ background: "linear-gradient(90deg, #4D8223, #0F5A16)", color: "#fff" },
	{ background: "linear-gradient(90deg, #F2E553, #FF9900)", color: "#000" },
];

/** The big coloured links of a page that leads to others. */
export const HubTiles = ({
	list,
}: {
	list: { name: string; link: string }[];
}) => (
	<div className="row mx-0 g-2 g-md-4 py-4">
		{list.map((item, i) => (
			<div className="col-6 col-md-4 productCard" key={item.link}>
				<Link
					to={item.link}
					className="d-flex align-items-center justify-content-center text-center text2 text-decoration-none h-100 eachProduct fontReduceBig p-2 py-3"
					style={{ ...COLOURS[i % COLOURS.length], borderRadius: "30px" }}
				>
					{item.name}
				</Link>
			</div>
		))}
	</div>
);
