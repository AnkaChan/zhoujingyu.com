import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const posts = defineCollection({
    loader: glob({ base: "./src/content/posts", pattern: "**/*.md" }),
    schema: ({ image }) =>
        z.object({
            title: z.string(),
            description: z.string(),
            pubDate: z.coerce.date(),
            updatedDate: z.coerce.date().optional(),
            cover: image().optional(),
        }),
});

const works = defineCollection({
    loader: glob({ base: "./src/content/works", pattern: "**/index.md" }),
    schema: ({ image }) =>
        z.object({
            title: z.string().optional(),
            date: z.coerce.date(),
            medium: z.string().optional(),
            description: z.string().optional(),
            alt: z.string().optional(),
            image: image(),
        }),
});

export const collections = { posts, works };
