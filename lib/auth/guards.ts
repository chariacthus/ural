import "server-only";
import { notFound } from "next/navigation";
import { getCurrentPerson, type CurrentPerson } from "./session";

/*
 * Guards for pages. The app layout shows the entry screen to anyone who is
 * not signed in, at whatever address they asked for, but a layout does not
 * stop the page beneath it from rendering. So every page checks for itself
 * and renders nothing when there is no person:
 *
 *   const person = await getPerson();
 *   if (!person) return null;
 *
 * No redirect is involved: after a correct key the same address simply
 * renders again, now with its page.
 */

/** The signed-in person, or null. */
export async function getPerson(): Promise<CurrentPerson | null> {
  return getCurrentPerson();
}

/**
 * The signed-in admin, or null when nobody is signed in. For a signed-in
 * person who is not the admin, the page does not exist.
 */
export async function getAdmin(): Promise<CurrentPerson | null> {
  const person = await getCurrentPerson();
  if (!person) return null;
  if (!person.isAdmin) notFound();
  return person;
}
