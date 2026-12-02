/* How things are worded and shortened on screen. Shared by browser components. */

/** "NVIDIA: Nemotron 3.5 Super VL" -> "Nemotron 3.5 Super VL"; an id -> its last part. */
export function shortModelName(nameOrId: string): string {
  const withoutVendor = nameOrId.replace(/^[^:/]+:\s+/, "");
  const lastPart = withoutVendor.split("/").pop() ?? withoutVendor;
  return lastPart.replace(/:free$/, "");
}

/** The host of a web address without "www.", for a source chip. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** A clock time in the viewer's own time zone, e.g. "01:00". */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** The first character of a name as a person reads it (an emoji counts as one). */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : "?";
}
