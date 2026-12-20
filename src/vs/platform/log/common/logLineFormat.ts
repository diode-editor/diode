/** Local `HH:MM:SS.mmm`, as in VS Code logs. */
function formatTimestamp(timestamp: number): string {
    const d = new Date(timestamp);
    const pad = (n: number, width = 2): string => String(n).padStart(width, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/**
 * A log line as the Output panel shows it: `HH:MM:SS.mmm [level] text`. The stock `log` grammar highlights the level
 * only in square brackets. Shared by the window and the extension host, which formats a plain channel's `info(...)`.
 */
export function formatLogLine(timestamp: number, levelName: string, text: string): string {
    return `${formatTimestamp(timestamp)} [${levelName}] ${text}`;
}
