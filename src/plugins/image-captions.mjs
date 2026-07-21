import { defineHastPlugin } from "satteri";

export const imageCaptions = defineHastPlugin({
    name: "image-captions",
    element: {
        filter: ["img"],
        visit(node, ctx) {
            const title = node.properties?.title;

            if (typeof title !== "string" || !title.trim()) {
                return;
            }

            const parent = ctx.parent(node);

            if (
                parent?.type !== "element" ||
                parent.tagName !== "p" ||
                parent.children.length !== 1
            ) {
                return;
            }

            const image = structuredClone(node);
            image.properties = { ...image.properties };
            delete image.properties.title;

            ctx.replaceNode(parent, {
                type: "element",
                tagName: "figure",
                properties: {},
                children: [
                    image,
                    {
                        type: "element",
                        tagName: "figcaption",
                        properties: {},
                        children: [
                            {
                                type: "text",
                                value: title.trim(),
                            },
                        ],
                    },
                ],
            });
        },
    },
});
