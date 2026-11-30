import Card from "./components/Card.astro";

export const card = Card;

export function greet(name: string): string {
    return `Hello, ${name}`;
}
