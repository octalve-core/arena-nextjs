import axios from "axios";

// The server keeps one session token per user per channel (the `frontend-source` header names the channel) and
// rejects a write whose token is not the latest one for that channel. The channel must therefore be the same on
// the login request and on every request after it: the browser always says "webuser" (ISS-0026).
export const SetAuthToken = (token?) => {
	if (token) axios.defaults.headers.common["Authorization"] = token;
	else delete axios.defaults.headers.common["Authorization"];
};

// Same origin by default: the API now lives in this Next.js app under /api/v1.
export const useURL = process.env.NEXT_PUBLIC_BASE_URL || "";
// export const useURL =
// 	process.env.NODE_ENV === "development"
// 		? "http://localhost:8801"
// 		: process.env.NEXT_PUBLIC_BASE_URL;

export const SetDefaultHeaders = () => {
	axios.defaults.baseURL = useURL;
	axios.defaults.headers.common["frontend-source"] = "webuser";
};
