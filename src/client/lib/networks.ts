/**
 * The provider's network list reaches the pages in two shapes they know how to draw: plain names
 * (`"MTN"`) or objects with an image (`{ name, image: { url, name } }`). Anything else (an object with no
 * image, a number, null) used to be rendered as a React child and crashed the page (React error #31).
 * Normalised once, where the list enters the store.
 */
export function normalizeNetworks(data: unknown): any[] {
	if (!Array.isArray(data)) return [];
	return data
		.filter(item => item !== null && item !== undefined)
		.map((item: any) => {
			if (typeof item === "string") return item;
			if (item && typeof item === "object") {
				if (item.image) return item; // the pages' image branch
				const name = item.name ?? item.network;
				if (typeof name === "string") return name;
			}
			return String(item);
		});
}
