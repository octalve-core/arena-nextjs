"use client";

import React, { useEffect } from "react";
import { Provider } from "react-redux";
import "bootstrap/dist/js/bootstrap";
import AOS from "aos";
import DataProvider from "../store/Context";
import Store from "../store/Store";
import Routers from "./Routes";
import { SetAuthToken, SetDefaultHeaders } from "../store/Config";
import { TOKEN } from "../store/Actions/ActionTypes";
import { loadUser } from "../store/Actions/AuthActions";
import { hidePreloader } from "../lib/preloader";

// This module only ever loads in the browser (see ClientOnly.tsx).
AOS.init({ once: false });
SetDefaultHeaders();

if (localStorage.getItem(TOKEN)) {
	SetAuthToken(localStorage.getItem(TOKEN));
}

const App = () => {
	useEffect(() => {
		Store.dispatch(loadUser());
		const timer = setTimeout(hidePreloader, 333);
		return () => clearTimeout(timer);
	}, []);

	return (
		<Provider store={Store}>
			<DataProvider>
				<Routers />
			</DataProvider>
		</Provider>
	);
};

export default App;
