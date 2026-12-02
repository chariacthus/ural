import "server-only";
import { notFound, redirect } from "next/navigation";
import { getCurrentPerson, type CurrentPerson } from "./session";

/*
 * Guards for pages. The app layout already shows the entry screen to anyone
 * who is not signed in, but every page still checks for itself: a page must
 * never rely on its layout for access control.
 */

/** The signed-in person; sends everyone else to the entry screen. */
export async function requirePerson(): Promise<CurrentPerson> {
  const person = await getCurrentPerson();
  if (!person) redirect("/");
  return person;
}

/** The signed-in admin; for anyone else the page does not exist. */
export async function requireAdmin(): Promise<CurrentPerson> {
  const person = await requirePerson();
  if (!person.isAdmin) notFound();
  return person;
}
