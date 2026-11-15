"use client";

/**
 * Thin react-router-dom compatibility layer over next/navigation.
 *
 * The legacy app was written against react-router v6. Rather than touching
 * ~50 call sites, the same API (`Link`, `useNavigate`, `useParams`,
 * `useLocation`, `useSearchParams`) is provided here on top of the Next.js
 * router. URL shape is unchanged: `/:page`, `/:page/:id`, `/:page/:id/:step`.
 */
import React, { useCallback, useMemo } from "react";
import NextLink from "next/link";
import {
	usePathname,
	useRouter,
	useSearchParams as useNextSearchParams,
} from "next/navigation";

type LinkProps = Omit<React.ComponentProps<typeof NextLink>, "href"> & {
	to: string;
};

export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(
	({ to, ...rest }: any, ref) => <NextLink ref={ref} href={to} {...rest} />
);
Link.displayName = "Link";

export type NavigateFn = (
	to: string | number,
	options?: { replace?: boolean }
) => void;

export function useNavigate(): NavigateFn {
	const router = useRouter();
	return useCallback(
		(to, options) => {
			if (typeof to === "number") {
				if (to < 0) router.back();
				else if (to > 0) router.forward();
				return;
			}
			if (options?.replace) router.replace(to);
			else router.push(to);
		},
		[router]
	);
}

export function useLocation() {
	const pathname = usePathname() || "/";
	const search = useNextSearchParams()?.toString() || "";
	return useMemo(
		() => ({
			pathname,
			search: search ? `?${search}` : "",
			hash: "",
			state: null as unknown,
		}),
		[pathname, search]
	);
}

export function useParams(): {
	page?: string;
	id?: string;
	step?: string;
} {
	const pathname = usePathname() || "/";
	return useMemo(() => {
		const [page, id, step] = pathname.split("/").filter(Boolean);
		return { page, id, step };
	}, [pathname]);
}

export function useSearchParams(): [
	URLSearchParams,
	(next: Record<string, string> | URLSearchParams) => void,
] {
	const params = useNextSearchParams();
	const router = useRouter();
	const pathname = usePathname() || "/";
	const setParams = useCallback(
		(next: Record<string, string> | URLSearchParams) => {
			const query = new URLSearchParams(next as any).toString();
			router.push(query ? `${pathname}?${query}` : pathname);
		},
		[router, pathname]
	);
	return [new URLSearchParams(params?.toString() || ""), setParams];
}
