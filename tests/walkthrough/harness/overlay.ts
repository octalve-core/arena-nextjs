/**
 * Injected into every document of the recorded page (context.addInitScript), so it is part of the VIDEO:
 *  - a visible cursor that follows the real mouse (headless Chromium does not draw one),
 *  - a ripple on every real mouse press,
 *  - a caption bar with the step counter, the signed-in role and what is being shown.
 * It only draws. It never clicks, types or changes the application.
 */
export function installOverlay(): void {
	const STORE = "__wt_state";
	const read = (): {
		x: number;
		y: number;
		cap?: [number, number, string, string];
	} => {
		try {
			return JSON.parse(sessionStorage.getItem(STORE) || "{}");
		} catch {
			return {} as any;
		}
	};
	const write = (patch: object) => {
		try {
			sessionStorage.setItem(STORE, JSON.stringify({ ...read(), ...patch }));
		} catch {
			/* storage blocked: the overlay still works for this document */
		}
	};

	const mount = () => {
		if (document.getElementById("wt-root")) return;
		const root = document.createElement("div");
		root.id = "wt-root";
		root.setAttribute("aria-hidden", "true");
		root.innerHTML = `
<style>
#wt-root{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font:600 15px/1.25 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#wt-cursor{position:fixed;left:0;top:0;width:26px;height:26px;transform:translate(-100px,-100px);transition:transform .06s linear;filter:drop-shadow(0 1px 2px rgba(0,0,0,.55))}
#wt-ripple{position:fixed;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:3px solid #ff3d00;background:rgba(255,61,0,.25);opacity:0;pointer-events:none}
#wt-ripple.go{animation:wt-r .55s ease-out}
@keyframes wt-r{0%{opacity:.95;transform:scale(.4)}100%{opacity:0;transform:scale(4.2)}}
#wt-bar{position:fixed;left:0;right:0;bottom:0;height:40px;display:flex;align-items:center;gap:12px;padding:0 14px;background:#111827;color:#fff;border-top:2px solid #ff3d00;box-sizing:border-box}
#wt-bar .chip{flex:none;padding:3px 9px;border-radius:999px;background:#ff3d00;color:#fff;font-size:12px;letter-spacing:.04em}
#wt-bar .role{flex:none;padding:3px 9px;border-radius:999px;background:#374151;color:#e5e7eb;font-size:12px;text-transform:uppercase}
#wt-bar .text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
:root{--dei-bottom:56px}
</style>
<svg id="wt-cursor" viewBox="0 0 24 24"><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>
<div id="wt-ripple"></div>
<div id="wt-bar"><span class="chip" id="wt-step"></span><span class="role" id="wt-role"></span><span class="text" id="wt-text"></span></div>`;
		document.documentElement.appendChild(root);

		const cursor = root.querySelector<HTMLElement>("#wt-cursor")!;
		const ripple = root.querySelector<HTMLElement>("#wt-ripple")!;
		const move = (x: number, y: number) => {
			cursor.style.transform = `translate(${x - 3}px,${y - 2}px)`;
		};
		const saved = read();
		if (typeof saved.x === "number") move(saved.x, saved.y);

		addEventListener(
			"mousemove",
			e => {
				move(e.clientX, e.clientY);
				write({ x: e.clientX, y: e.clientY });
			},
			true
		);
		addEventListener(
			"mousedown",
			e => {
				ripple.style.left = `${e.clientX}px`;
				ripple.style.top = `${e.clientY}px`;
				ripple.classList.remove("go");
				void ripple.offsetWidth;
				ripple.classList.add("go");
			},
			true
		);

		const caption = (n: number, total: number, role: string, text: string) => {
			(root.querySelector("#wt-step") as HTMLElement).textContent = total
				? `STEP ${n}/${total}`
				: `STEP ${n}`;
			(root.querySelector("#wt-role") as HTMLElement).textContent = role;
			(root.querySelector("#wt-text") as HTMLElement).textContent = text;
			write({ cap: [n, total, role, text] });
		};
		(window as any).__wtCaption = caption;
		if (saved.cap)
			caption(saved.cap[0], saved.cap[1], saved.cap[2], saved.cap[3]);
	};

	if (document.documentElement) mount();
	else document.addEventListener("readystatechange", mount, { once: true });
	document.addEventListener("DOMContentLoaded", mount, { once: true });
}
