export function toLf(text: string): string {
    return text.replace(/\r\n?/g, "\n");
}
