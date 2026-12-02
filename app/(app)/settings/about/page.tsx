import { Suspense } from "react";
import Link from "next/link";
import { SignedIn } from "@/components/app/signed-in";

/*
 * About and privacy (PLAN.md section 12). Plain language, and only claims
 * that are true of how the site is built: if the code changes what is stored
 * or who processes it, this page changes with it.
 */
export default function AboutPage() {
  return (
    <Suspense fallback={null}>
      <SignedIn>
        <About />
      </SignedIn>
    </Suspense>
  );
}

function About() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <p className="text-sm text-muted">
        <Link href="/settings" className="hit-44 underline underline-offset-4 hover:text-fg">
          Settings
        </Link>
      </p>
      <h1 className="mt-2 text-base font-semibold">About and privacy</h1>
      <p className="mt-3 text-muted">
        ural is a private chat site run by its owner for themselves and their friends. It uses
        free AI models only. This page says what happens to what you type.
      </p>

      <Section title="What is stored">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Nothing that says who you are. Everyone enters with the same key, and each device
            gets a space of its own: your chats and memory are tied to this browser, not to a
            name or an account.
          </li>
          <li>Your chats: the messages you type and ural&apos;s answers (not incognito chats).</li>
          <li>Your memory: the short facts ural keeps about you.</li>
          <li>When you were last active, and whether you have seen the intro.</li>
        </ul>
        <p className="mt-3">All of it is stored in a database in Frankfurt, Germany.</p>
        <p className="mt-3">
          Because your space belongs to this browser, it does not follow you to another device,
          and clearing the browser&apos;s data cuts you off from it. A space that has not been
          visited for 400 days is deleted, with everything in it.
        </p>
      </Section>

      <Section title="What is not stored">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Files and images you attach. They are read in your browser and sent with that one
            message. Only the file&apos;s name and type are kept with the message.
          </li>
          <li>Voice audio. Speech is turned into text on your own device and never leaves it.</li>
          <li>
            Your IP address and your location. Your country is used for a single request, to
            give the right emergency number, and then forgotten. To limit wrong keys on the
            entry screen, a scrambled fingerprint of an address is kept for a short time, never
            the address.
          </li>
        </ul>
      </Section>

      <Section title="Who processes your messages">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-fg">OpenRouter and the model&apos;s provider.</strong>{" "}
            Each message, with recent messages from the same chat and your memory, is sent to
            OpenRouter, which passes it to the company running the model that answers. Some
            providers of free models may store what they receive or use it to train their
            models.
          </li>
          <li>
            <strong className="font-semibold text-fg">Tavily.</strong> When a question is about
            something current, ural searches the web by itself: a short search query, your
            message or a query written from the conversation, is sent to Tavily. The web button
            makes it search for certain. In private mode ural searches only when you press that
            button.
          </li>
          <li>
            <strong className="font-semibold text-fg">Vercel</strong> hosts the site. It keeps
            technical request logs (time, address of the page, status, browser type and IP
            address) for a short time. ural never writes message contents to logs.
          </li>
          <li>
            <strong className="font-semibold text-fg">Neon</strong> runs the database.
          </li>
        </ul>
      </Section>

      <Section title="Incognito chat">
        <p>
          An incognito chat is never saved: not the chat, not a single message, and nothing from
          it goes into your memory. What ural remembers about you is not used in it either. It
          exists only on your screen, so once you leave it, it is gone for good.
        </p>
        <p className="mt-3">
          Your messages are still sent to OpenRouter and the model&apos;s provider so that ural
          can answer. Incognito means that ural keeps nothing, not that the provider does.
        </p>
      </Section>

      <Section title="The owner">
        <p>
          The person who runs this site manages the database, so they are technically able to
          read chats and memory stored in it.
        </p>
      </Section>

      <Section title="Deleting your data">
        <p>
          Go to{" "}
          <Link href="/settings" className="underline underline-offset-4 hover:text-fg">
            Settings
          </Link>{" "}
          and choose &ldquo;Delete all my chats and memory&rdquo;. They are removed from the
          database at once. You can also delete a single chat from the sidebar, which removes
          its messages at once, or a single memory on the Memory page.
        </p>
      </Section>

      <Section title="What ural does not do">
        <p>No analytics, no trackers, no ads, and nothing in your browser talks to anyone but this site.</p>
      </Section>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-3 text-[15px] leading-relaxed text-muted">{children}</div>
    </section>
  );
}
