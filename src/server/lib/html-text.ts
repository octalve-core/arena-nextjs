const ENTITIES: Record<string, string> = {
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&quot;": '"',
	"&#39;": "'",
	"&apos;": "'",
	"&nbsp;": " ",
};

/**
 * A readable plain-text version of one of our mail templates, for the dev inbox. Links survive as
 * `label (url)`; everything else is stripped. This is a display aid for trusted, template-rendered mail,
 * NOT an HTML sanitiser: the result is only ever shown as text.
 */
export function htmlToText(html: string): string {
	return html
		.replace(/<head[\s\S]*?<\/head>/gi, "")
		.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
		.replace(
			/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
			(_m, href: string, label: string) => {
				const text = label.replace(/<[^>]+>/g, "").trim();
				return text && text !== href ? `${text} (${href})` : href;
			}
		)
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(p|div|h[1-6]|li|tr|table)>/gi, "\n\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp);/g, e => ENTITIES[e] ?? e)
		.split("\n")
		.map(line => line.trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}
