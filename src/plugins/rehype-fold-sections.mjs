import { h } from "hastscript";
import { SKIP, visit } from "unist-util-visit";

export function rehypeFoldSections() {
	return (tree, file) => {
		if (file.data.astro?.frontmatter?.foldSections !== true) return;

		const aliases = file.data.astro.frontmatter.sectionAliases;
		if (aliases) {
			visit(tree, "element", (node) => {
				const alias = aliases[node.properties?.id];
				if (/^h[2-6]$/.test(node.tagName) && typeof alias === "string") {
					node.properties.dataSectionAlias = alias;
				}
			});
		}

		let count = 0;
		visit(tree, "element", (section, index, parent) => {
			const [heading, ...body] = section.children;
			if (section.tagName !== "section" || heading?.tagName !== "h2" || !parent) return;

			// Keep the original heading ID for section links and Astro's table of contents.
			heading.children = heading.children.filter((child) =>
				!(child.tagName === "a" && child.properties?.className?.includes("anchor")),
			);
			const number = String(++count).padStart(2, "0");
			parent.children[index] = h("details.post-section-fold", [
				h("summary", [h("span.post-section-number", { ariaHidden: "true", dataPagefindIgnore: true }, number), heading]),
				h("div.post-section-body", body),
			]);
			return SKIP;
		});
		if (count) {
			const firstSection = tree.children.findIndex((node) =>
				node.tagName === "details" || node.tagName === "section",
			);
			tree.children.splice(firstSection < 0 ? tree.children.length : firstSection, 0,
				h("post-section-controls", {
					hidden: true,
					dataPagefindIgnore: true,
					dataDeferSections: file.data.astro.frontmatter.deferSections === true &&
						!file.data.astro.frontmatter.password && !file.data.astro.frontmatter.passwordEnv ? "" : undefined,
				}, [
					h("button", { type: "button", dataFoldAction: "expand" }, "全部展开"),
					h("button", { type: "button", dataFoldAction: "collapse" }, "全部收起"),
				]),
			);
		}
	};
}
