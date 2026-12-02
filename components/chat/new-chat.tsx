"use client";

import { useApp } from "@/components/app/app-context";
import { ChatView } from "./chat-view";

/**
 * The empty chat on the home page. Its key changes whenever the person asks
 * for a new chat, which throws away the previous conversation's state even
 * though the address may already be "/".
 */
export function NewChat() {
  const { newChatKey } = useApp();
  return <ChatView key={newChatKey} chat={null} messages={[]} />;
}
