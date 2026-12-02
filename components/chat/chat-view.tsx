"use client";

import type { ChatMessage, ChatSummary } from "@/lib/chat/contract";

type Props = {
  /** Null for a new chat that has no messages yet. */
  chat: ChatSummary | null;
  /** The chat's messages so far, oldest first. */
  messages: ChatMessage[];
};

/** A conversation: the messages and the composer. Placeholder until milestone 2 lands. */
export function ChatView({ chat, messages }: Props) {
  return (
    <main className="flex flex-1 items-center justify-center p-8">
      <p className="text-muted">
        {chat ? `${chat.title}: ${messages.length} messages` : "The chat arrives with the next milestone."}
      </p>
    </main>
  );
}
