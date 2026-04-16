// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import rehypeSlug from "rehype-slug";
import rehypeTitleFigure from "rehype-title-figure";
import rehypeCallouts from "rehype-callouts";
import mdx from "@astrojs/mdx";
import rehypeAutolinkHeadings from "rehype-autolink-headings";

// https://astro.build/config
export default defineConfig({
    site: "https://zhoujingyu.com",
    integrations: [sitemap(), mdx()],
    vite: {
        plugins: [tailwindcss()],
    },
    markdown: {
        shikiConfig: {
            themes: {
                light: 'github-light',
                dark: 'github-dark',
            },
        },
        remarkPlugins: [],
        rehypePlugins: [
            rehypeSlug,
            // @ts-ignore
            rehypeTitleFigure,
            [rehypeCallouts, {theme: "github"}],
            [rehypeAutolinkHeadings, { behavior: "append", content: {type: "text", value: "#",}}],
        ],
        remarkRehype: {
            footnoteLabel: "脚注",
            footnoteBackContent: "^",
        },
    },
    experimental: {
        svgo: true,
    },
});
