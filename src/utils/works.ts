import { getCollection, type CollectionEntry } from "astro:content";
import { formatDate } from "./date";

type WorkData = CollectionEntry<"works">["data"];

export const getWorkSlug = (id: string): string => id.replace(/\/index$/, "");

export function getWorkAlt(data: WorkData): string {
    if (data.alt) return data.alt;
    if (data.title) return data.title;
    const date = formatDate(data.date);
    if (data.medium) {
        const medium = `${data.medium[0].toUpperCase()}${data.medium.slice(1)}`;
        return `${medium} painting created on ${date}.`;
    }
    return `Artwork created on ${date}.`;
}

export const getSortedWorks = async () =>
    (await getCollection("works")).sort(
        (a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
    );
