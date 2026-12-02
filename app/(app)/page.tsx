import { Suspense } from "react";
import { SignedIn } from "@/components/app/signed-in";
import { NewChat } from "@/components/chat/new-chat";

/** The home of the app: an empty chat, ready for the first message. */
export default function Home() {
  return (
    <Suspense fallback={null}>
      <SignedIn>
        <NewChat />
      </SignedIn>
    </Suspense>
  );
}
