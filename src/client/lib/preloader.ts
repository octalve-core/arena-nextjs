/**
 * Fades out the full-screen loader rendered by app/layout.tsx.
 * The node is owned by React, so it is hidden with CSS and never removed by
 * hand: deleting it makes React throw "insertBefore/removeChild: node is not a
 * child" on the next reconcile of <body>.
 */
export const hidePreloader = () => {
	const preloader = document.getElementById("app-preloader");
	if (preloader) preloader.dataset.hidden = "true";
};
