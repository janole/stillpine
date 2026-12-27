/** A query string with bare flags such as `?pause` kept bare, and the commas and colons readable. */
export function searchText(query: URLSearchParams): string
{
    const text = query.toString().replaceAll("=&", "&").replace(/=$/, "").replaceAll("%2C", ",").replaceAll("%3A", ":");
    return text ? `?${text}` : "";
}
