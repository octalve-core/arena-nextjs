/** "3h:20m": how long until `time` (used in the "account suspended, try again in ..." message). */
export const coundownTimer = (time: unknown): string => {
	const distance = new Date(time as string).getTime() - new Date().getTime();
	const hours = Math.floor(
		(distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)
	);
	const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
	return `${hours}h:${minutes}m`;
};
