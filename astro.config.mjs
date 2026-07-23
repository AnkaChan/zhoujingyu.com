// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { satteri } from "@astrojs/markdown-satteri";
import { imageCaptions } from "./src/plugins/image-captions.mjs";

// https://astro.build/config
export default defineConfig({
    site: "https://zhoujingyu.com",
    integrations: [sitemap()],
    image: {
        layout: "constrained",
        breakpoints: [480, 640, 828, 1080, 1280],
        responsiveStyles: false,
    },
    markdown: {
        processor: satteri({
            hastPlugins: [imageCaptions],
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
