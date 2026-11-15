import React, { useContext, useEffect } from "react";
import Notification from "../components/Notification";
import { GlobalState } from "../store/Context";

const MainNotifications = () => {
	let { setStateName } = useContext(GlobalState);
	useEffect(() => {
		setStateName("notifications");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);
	return <Notification />;
};

export default MainNotifications;
