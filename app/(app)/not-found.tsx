import Link from "next/link";

/** Inside the app: a chat or page that does not exist (or is not yours). */
export default function AppNotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="font-normal text-muted">That page doesn&apos;t exist.</h1>
      <Link
        href="/"
        className="flex h-9 items-center rounded-full bg-raised px-4 text-sm font-medium hover:bg-line-strong pointer-coarse:h-11"
      >
        New chat
      </Link>
    </main>
  );
}
