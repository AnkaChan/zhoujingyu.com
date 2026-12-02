import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const posts = defineCollection({
    loader: glob({ base: "./src/content/posts", pattern: "**/*.md" }),
    schema: ({ image }) =>
        z.object({
            title: z.string(),
            description: z.string().optional(),
            pubDate: z.coerce.date(),
            updatedDate: z.coerce.date().optional(),
            category: z.enum(["writing", "painting"]).default("writing"),
            medium: z.string().optional(),
            cover: image().optional(),
            coverAlt: z.string().optional(),
        }),
});

export const collections = { posts };
