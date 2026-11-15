import "react";

// The legacy JSX passes a few attributes the DOM typings don't declare. React
// renders them as-is; declaring them here keeps the port compiling without
// touching dozens of call sites.
declare module "react" {
	interface HTMLAttributes<T> {
		name?: string; // react-scroll style anchors: <section name="about">
	}
	interface SelectHTMLAttributes<T> {
		placeholder?: string;
		readOnly?: boolean;
		type?: string;
	}
	interface ButtonHTMLAttributes<T> {
		to?: string;
	}
}

// ionicons web component (loaded from app/layout.tsx). React 19 types keep
// the JSX namespace on `React.JSX` (the global one is gone).
declare module "react" {
	namespace JSX {
		interface IntrinsicElements {
			"ion-icon": any;
		}
	}
}
