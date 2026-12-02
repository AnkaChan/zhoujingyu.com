// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { imageCaptions } from "./src/plugins/image-captions.mjs";
import { githubAlerts } from "./src/plugins/github-alerts.mjs";

// https://astro.build/config
export default defineConfig({
    site: "https://zhoujingyu.com",
    redirects: {
        "/papers/nedo": "/nedo/",
        "/links": "/#links",
        "/writings": "/posts/",
        "/paintings": "/posts/?category=painting",
        "/works/2024-11-16": "/posts/2024-11-16/",
        "/works/2024-12-15": "/posts/2024-12-15/",
        "/works/2025-03-07": "/posts/2025-03-07/",
        "/works/2026-06-21": "/posts/2026-06-21/",
    },
    integrations: [sitemap()],
    image: {
        layout: "constrained",
        breakpoints: [480, 640, 828, 1080, 1280, 1664, 2048],
        responsiveStyles: false,
    },
    markdown: {
        processor: satteri({
            hastPlugins: [imageCaptions, githubAlerts],
            features: {
                gfm: {
                    footnotes: {
                        label: "脚注",
                        backContent: "^",
                    },
                },
            },
        }),
        shikiConfig: {
            themes: {
                light: "github-light",
                dark: "github-dark",
            },
        },
    },
});
