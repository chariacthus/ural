import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ChatView } from "@/components/chat/chat-view";
import { getPerson } from "@/lib/auth/guards";
import { getChatWithMessages } from "@/lib/chat/store";

const ChatId = z.uuid();

/** One saved chat. A chat that is not this person's does not exist for them. */
export default function ChatPage({ params }: PageProps<"/c/[id]">) {
  return (
    <Suspense fallback={null}>
      <SavedChat params={params} />
    </Suspense>
  );
}

async function SavedChat({ params }: Pick<PageProps<"/c/[id]">, "params">) {
  const person = await getPerson();
  if (!person) return null;

  const { id } = await params;
  if (!ChatId.safeParse(id).success) notFound();

  const saved = await getChatWithMessages(person.id, id);
  if (!saved) notFound();

  return <ChatView key={saved.chat.id} chat={saved.chat} messages={saved.messages} />;
}
