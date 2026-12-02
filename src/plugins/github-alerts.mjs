import { defineHastPlugin } from "satteri";

const ALERT_META = {
    note: {
        label: "Note",
        iconPath:
            "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM8 5v.01M8 7.5v3.5",
    },
    tip: {
        label: "Tip",
        iconPath:
            "M6 12.5h4M6.5 14h3M5.5 10.5c-.9-.9-1.5-2.1-1.5-3.5a4 4 0 1 1 8 0c0 1.4-.6 2.6-1.5 3.5-.3.3-.5.7-.5 1.1V12H6v-.4c0-.4-.2-.8-.5-1.1Z",
    },
    important: {
        label: "Important",
        iconPath:
            "M2.5 3.5A1.5 1.5 0 0 1 4 2h8a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 12 12H6l-3.5 2.5v-11ZM8 5v2.5M8 9.5v.01",
    },
    warning: {
        label: "Warning",
        iconPath:
            "M7.13 2.5a1 1 0 0 1 1.74 0l5.2 9.25A1 1 0 0 1 13.2 13.25H2.8a1 1 0 0 1-.87-1.5l5.2-9.25ZM8 6v3M8 11v.01",
    },
    caution: {
        label: "Caution",
        iconPath:
            "M5.2 2h5.6l3.2 3.2v5.6L10.8 14H5.2L2 10.8V5.2L5.2 2ZM8 5.25v3.25M8 10.75v.01",
    },
};

const ALERT_MARKER_RE =
    /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\r?\n|[ \t]*$)/i;

export const githubAlerts = defineHastPlugin({
    name: "github-alerts",
    element: {
        filter: ["blockquote"],
        visit(node, ctx) {
            const children = node.children ?? [];
            const firstElementIndex = children.findIndex(
                (child) => child.type === "element",
            );

            if (firstElementIndex === -1) return;

            const firstElement = children[firstElementIndex];
            if (
                firstElement.tagName !== "p" ||
                !Array.isArray(firstElement.children) ||
                firstElement.children.length === 0
            ) {
                return;
            }

            const firstChild = firstElement.children[0];
            if (firstChild.type !== "text") return;

            const match = firstChild.value.match(ALERT_MARKER_RE);
            if (!match) return;

            const type = match[1].toLowerCase();
            const meta = ALERT_META[type];
            if (!meta) return;

            const clonedChildren = structuredClone(children);
            const targetParagraph = clonedChildren[firstElementIndex];
            const remainder = targetParagraph.children[0].value.slice(
                match[0].length,
            );

            if (remainder.length > 0) {
                targetParagraph.children[0].value = remainder;
            } else {
                targetParagraph.children.shift();
                if (
                    targetParagraph.children[0]?.type === "element" &&
                    targetParagraph.children[0]?.tagName === "br"
                ) {
                    targetParagraph.children.shift();
                }
            }

            const hasParagraphContent = targetParagraph.children.some(
                (child) =>
                    child.type !== "text" || child.value.trim().length > 0,
            );

            if (!hasParagraphContent) {
                clonedChildren.splice(firstElementIndex, 1);
            }

            const titleNode = {
                type: "element",
                tagName: "p",
                properties: {
                    className: ["markdown-alert-title"],
                },
                children: [
                    {
                        type: "element",
                        tagName: "svg",
                        properties: {
                            className: ["markdown-alert-icon"],
                            viewBox: "0 0 16 16",
                            fill: "none",
                            ariaHidden: "true",
                        },
                        children: [
                            {
                                type: "element",
                                tagName: "path",
                                properties: {
                                    d: meta.iconPath,
                                    stroke: "currentColor",
                                    strokeWidth: "1.4",
                                    strokeLinecap: "round",
                                    strokeLinejoin: "round",
                                },
                                children: [],
                            },
                        ],
                    },
                    {
                        type: "text",
                        value: meta.label,
                    },
                ],
            };

            ctx.replaceNode(node, {
                type: "element",
                tagName: "div",
                properties: {
                    className: ["markdown-alert", `markdown-alert-${type}`],
                    dataAlert: type,
                },
                children: [titleNode, ...clonedChildren],
            });
        },
    },
});
