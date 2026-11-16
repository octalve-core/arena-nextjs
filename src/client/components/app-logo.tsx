import { Link } from "@/client/lib/router";
// import whiteLogo from "../Assets/brand-white.png";
// import darkLogo from "../Assets/brand-dark.png";
const dataarena1 = "/Assets/dataarena1.png";

const AppLogo = ({ height, type }: any) => {
	return (
		<Link to="/" className="" aria-label="Data Arena home">
			{type === "dark" ? (
				<img src={dataarena1} alt="" style={{ height: height }} />
			) : (
				<img src={dataarena1} alt="" style={{ height: height }} />
			)}
		</Link>
	);
};

export default AppLogo;
