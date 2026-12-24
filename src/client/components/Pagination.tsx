import { useEffect, useState } from "react";
import { JUMP, pageItems } from "../lib/pages";

type Props = {
	/** Told the page to show, counted from 0. */
	handlePageClick: (event: { selected: number }) => void;
	pageCount: number;
};

/**
 * The page buttons under a list. The list keeps the rows, this keeps the page number: when the number of pages
 * changes (a search, more rows a page) it asks for the same page again, or the last one there is, so a shorter list
 * never leaves the reader on a page that is gone (ISS-0080).
 */
export const MainPaginate = ({ handlePageClick, pageCount }: Props) => {
	const [selected, setSelected] = useState(0);
	const last = Math.max(0, pageCount - 1);
	const current = Math.min(selected, last);

	const goTo = (page: number) => {
		const next = Math.max(0, Math.min(page, last));
		setSelected(next);
		if (pageCount > 0) handlePageClick({ selected: next });
	};

	useEffect(() => {
		goTo(current);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pageCount]);

	if (!pageCount) return null;

	return (
		<nav aria-label="Pages">
			<ul className="list-unstyled d-flex align-items-center justify-content-end py-3">
				{pageItems(current, pageCount).map(item => {
					const isPage = typeof item === "number";
					return (
						<li key={item} className="mx-1">
							<button
								type="button"
								className={`d-block p-2 border rounded ${
									item === current ? "list-group-item-primary" : ""
								}`}
								aria-label={isPage ? `Page ${item + 1}` : `Jump ${item}`}
								aria-current={item === current ? "page" : undefined}
								onClick={() =>
									goTo(
										isPage ? item : current + (item === "back" ? -JUMP : JUMP)
									)
								}
							>
								{isPage ? item + 1 : "..."}
							</button>
						</li>
					);
				})}
			</ul>
		</nav>
	);
};
