import AppLogo from "../app-logo";
import { useNavigate } from "@/client/lib/router";

const routes = [
	{ name: "Home", url: "/" },
	{ name: "About", url: "#about" },
	{ name: "services", url: "#services" },
	{ name: "contact", url: "#contact" },
];

const HomeOneNav = () => {
	let navigate = useNavigate();
	return (
		<header>
			<nav className="navbar navbar-expand-lg navbar-dark">
				<div className="container-fluid">
					<AppLogo type="dark" height="50px" />
					<button
						className="navbar-toggler"
						type="button"
						data-bs-toggle="collapse"
						data-bs-target="#navbarNav"
						aria-controls="navbarNav"
						aria-expanded="false"
						aria-label="Toggle navigation"
					>
						<span
							className="navbar-toggler-icon"
							style={{ color: "#fff" }}
						></span>
					</button>
					<div className="collapse navbar-collapse" id="navbarNav">
						<ul className="navbar-nav mx-auto">
							{routes.map(route => (
								<li className="nav-item" key={route.name}>
									<a
										href={route.url}
										className="nav-link text-decoration-none text-white text-uppercase"
									>
										{route.name}
									</a>
								</li>
							))}
						</ul>
						<div className="action">
							<button
								type="button"
								onClick={() => navigate("/login")}
								className="btn btn-outline-secondary me-4 text-white fw-semibold text-uppercase"
								style={{ height: "40px", padding: "0 40px" }}
							>
								log in
							</button>
							<button
								type="button"
								onClick={() => navigate("/register")}
								className="btn btn-light me-4 fw-semibold"
								style={{ height: "40px", padding: "0 40px" }}
							>
								<p className="gradient-text m-0 text-uppercase">sign up</p>
							</button>
						</div>
					</div>
				</div>
			</nav>
		</header>
	);
};

export default HomeOneNav;
