import axios from "axios";

export const SetAuthToken = (token?) => {
	if (token) {
		axios.defaults.headers.common["Authorization"] = token;
		axios.defaults.headers.common["frontend-source"] = "webuser";
	} else {
		delete axios.defaults.headers.common["Authorization"];
		delete axios.defaults.headers.common["frontend-source"];
	}
};

// Same origin by default: the API now lives in this Next.js app under /api/v1.
export const useURL = process.env.NEXT_PUBLIC_BASE_URL || "";
// export const useURL =
// 	process.env.NODE_ENV === "development"
// 		? "http://localhost:8801"
// 		: process.env.NEXT_PUBLIC_BASE_URL;

export const SetDefaultHeaders = () => {
	axios.defaults.baseURL = useURL;
};
