import { ReactNode, useEffect, useRef } from "react";
import { SPIDER_FLOW_MARKUP } from "./spiderFlowMarkup";
import "./SpiderOverview.scss";

const COLOUR_CLASSES: Record<string, string> = {
	teal: "lit-teal",
	coral: "lit-coral",
	violet: "lit-violet",
	amber: "lit-amber",
	rose: "lit-rose",
	sky: "lit-sky",
};

const LIT_CLASSES = Object.values(COLOUR_CLASSES);

const ids = (value: string | undefined) =>
	(value ?? "").trim().split(/\s+/).filter(Boolean);

const pad = (n: number) => String(n).padStart(2, "0");

interface SpiderFlowProps {
	/**
	 * Run inside a scroll container of its own instead of the document.
	 *
	 * The page version scrolls the window and clears the fixed navbar; the
	 * embedded version is the scrollport itself, which is what lets the pinned
	 * diagram stick inside a dialog. Anything measured against the viewport has
	 * to follow: see `--sf-vh` below and `.spider-flow--embedded` in the stylesheet.
	 */
	embedded?: boolean;
	/** Page-level chrome (the Back pill) — rendered inside so it inherits the tokens. */
	children?: ReactNode;
}

/**
 * Walks the ANAMIKA data flow: a pinned diagram on the left, and step
 * copy on the right that lights up the nodes, paths and packets belonging to
 * whichever step the reader has scrolled to.
 *
 * The original standalone page drove this with scrollama; here it is a plain
 * IntersectionObserver whose band is collapsed to the vertical middle of the
 * scrollport (`-50% 0px -50% 0px`), which is what scrollama's `offset: 0.5`
 * amounts to. That drops two CDN <script> tags — worth doing in an app that
 * ships its own bundle, and it means the page works offline.
 */
export const SpiderFlow = ({ embedded = false, children }: SpiderFlowProps) => {
	const rootRef = useRef<HTMLDivElement>(null);

	// Embedded, the vh units in the stylesheet would still measure the window,
	// so a hero sized at 100vh would overflow a dialog that is only 94vh tall
	// and the pinned column would never fit. Publish the scrollport's real
	// height instead and let the stylesheet work off that.
	useEffect(() => {
		const el = rootRef.current;
		if (!embedded || !el) return;

		const publish = () => el.style.setProperty("--sf-vh", `${el.clientHeight}px`);
		publish();
		const observer = new ResizeObserver(publish);
		observer.observe(el);
		return () => observer.disconnect();
	}, [embedded]);

	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;

		const steps = Array.from(root.querySelectorAll<HTMLElement>(".step"));
		if (!steps.length) return;

		const nodes = Array.from(root.querySelectorAll<SVGElement>(".fo-node"));
		const paths = Array.from(root.querySelectorAll<SVGElement>(".fp"));
		const balls = Array.from(root.querySelectorAll<SVGElement>(".ball"));

		const byId = <T extends Element>(id: string) =>
			root.querySelector<T>(`#${id}`);

		const trustZone = byId<SVGElement>("trustZone");
		const trustLbl = byId<SVGElement>("trustLbl");
		const stepCtr = byId<HTMLElement>("stepCtr");
		const attLbl = byId<SVGTextElement>("lbl-att");
		// Step-only graphics (the protecting packet, the de-identifying record),
		// named per step by `data-show`.
		const reveals = Array.from(root.querySelectorAll<SVGElement>(".sf-reveal"));
		// Diagram-wide state classes named per step by `data-state`.
		const flowSvg = byId<SVGElement>("flowsvg");
		const allStates = steps.flatMap((s) => ids(s.dataset.state));

		const clearAll = () => {
			steps.forEach((s) => s.classList.remove("is-active"));
			nodes.forEach((n) => n.classList.remove(...LIT_CLASSES));
			paths.forEach((p) => {
				p.classList.remove("lit");
				p.classList.add("dim");
			});
			balls.forEach((b) => b.classList.remove("show"));
			attLbl?.classList.add("svg-hidden");
			attLbl?.classList.remove("lit");
			reveals.forEach((r) => r.classList.remove("show"));
			if (allStates.length) flowSvg?.classList.remove(...allStates);
			trustZone?.classList.remove("glow");
			trustLbl?.classList.remove("glow");
		};

		const activate = (step: HTMLElement) => {
			clearAll();
			step.classList.add("is-active");

			ids(step.dataset.nodes).forEach((id) => {
				const el = byId<SVGElement>(id);
				const colour = el?.dataset.col;
				if (el && colour && COLOUR_CLASSES[colour]) {
					el.classList.add(COLOUR_CLASSES[colour]);
				}
			});

			ids(step.dataset.paths).forEach((id) => {
				const el = byId<SVGElement>(id);
				if (!el) return;
				el.classList.remove("dim");
				el.classList.add("lit");
			});

			ids(step.dataset.balls).forEach((id) => {
				byId<SVGElement>(id)?.classList.add("show");
			});

			ids(step.dataset.show).forEach((id) => {
				byId<SVGElement>(id)?.classList.add("show");
			});

			const states = ids(step.dataset.state);
			if (states.length) flowSvg?.classList.add(...states);

			if (attLbl && step.dataset.attX && step.dataset.attY) {
				attLbl.setAttribute("x", step.dataset.attX);
				attLbl.setAttribute("y", step.dataset.attY);
				attLbl.classList.remove("svg-hidden");
				attLbl.classList.add("lit");
			}

			if (step.dataset.trust) {
				trustZone?.classList.add("glow");
				trustLbl?.classList.add("glow");
			}

			if (stepCtr) {
				stepCtr.textContent = `${pad(Number(step.dataset.step))} / ${pad(steps.length)}`;
			}
		};

		activate(steps[0]);

		const observer = new IntersectionObserver(
			(entries) => {
				// Deliberately no "deactivate on exit": between two tall steps
				// there are moments when nothing straddles the midline, and
				// clearing then would blank the diagram mid-scroll. The last
				// step to cross simply stays lit.
				const entered = entries.find((e) => e.isIntersecting);
				if (entered) activate(entered.target as HTMLElement);
			},
			// Embedded, the scrollport is this element rather than the window,
			// so the midline has to be measured against it.
			{ root: embedded ? root : null, rootMargin: "-50% 0px -50% 0px", threshold: 0 },
		);

		steps.forEach((s) => observer.observe(s));
		return () => observer.disconnect();
	}, [embedded]);

	// The markup is injected, so its buttons are wired here by delegation:
	// `data-open-dialog="<id>"` opens that native <dialog>, `data-close-dialog`
	// (or a click on the backdrop, which targets the dialog itself) closes it.
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;

		const onClick = (event: MouseEvent) => {
			const target = event.target as Element;

			const opener = target.closest<HTMLElement>("[data-open-dialog]");
			if (opener) {
				root
					.querySelector<HTMLDialogElement>(`#${opener.dataset.openDialog}`)
					?.showModal();
				return;
			}

			if (target.closest("[data-close-dialog]")) {
				target.closest("dialog")?.close();
			} else if (target instanceof HTMLDialogElement) {
				target.close();
			}
		};

		// Embedded, this page sits inside an MUI Dialog that closes on Escape.
		// Let Escape close only the inner <dialog> — the native cancel still
		// runs, it just never bubbles up to the outer one.
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape" && (event.target as Element).closest("dialog")) {
				event.stopPropagation();
			}
		};

		root.addEventListener("click", onClick);
		root.addEventListener("keydown", onKeyDown);
		return () => {
			root.removeEventListener("click", onClick);
			root.removeEventListener("keydown", onKeyDown);
		};
	}, []);

	return (
		<div
			className={`spider-flow${embedded ? " spider-flow--embedded" : ""}`}
			ref={rootRef}
		>
			{/*
			 * The diagram is a static, hand-tuned SVG authored as HTML — see
			 * spiderFlowMarkup.ts for why it is injected rather than written as
			 * JSX. The string is a compile-time constant with no interpolation,
			 * so there is no injection surface here.
			 */}
			<div dangerouslySetInnerHTML={{ __html: SPIDER_FLOW_MARKUP }} />
			{children}
		</div>
	);
};

export default SpiderFlow;
