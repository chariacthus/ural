"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChatIcon,
  MemoryIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  ShieldIcon,
  TrashIcon,
} from "@/components/icons";
import { MenuItem, Popover } from "@/components/ui/popover";
import { MAX_TITLE_CHARS, type ChatSummary } from "@/lib/chat/contract";
import { sendJson } from "@/lib/client/api";
import { useApp } from "./app-context";

/*
 * The left sidebar (PLAN.md section 6): New chat, the chat history grouped
 * into Today and Earlier, then Memory, Settings and (for the owner) Admin.
 * `collapsed` shows icons only.
 */

type Props = {
  collapsed?: boolean;
  /** Called when something in the sidebar takes the person elsewhere (closes the phone drawer). */
  onNavigate?: () => void;
};

const item =
  "flex h-10 w-full items-center gap-6 rounded-[10px] px-3 text-sm hover:bg-raised pointer-coarse:h-11";

/* The start of today in the viewer's time zone; null on the server. Cached so the value is stable. */
let dayStart: { day: string; at: number } | null = null;
function startOfToday(): number {
  const now = new Date();
  const day = now.toDateString();
  if (dayStart?.day !== day) {
    dayStart = { day, at: new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() };
  }
  return dayStart.at;
}
const never = () => () => {};
const onServer = () => null;

export function Sidebar({ collapsed = false, onNavigate }: Props) {
  const { person, chats, startNewChat } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const today = useSyncExternalStore<number | null>(never, startOfToday, onServer);

  function newChat() {
    startNewChat();
    router.push("/");
    onNavigate?.();
  }

  const recent = today === null ? chats : chats.filter((c) => Date.parse(c.updatedAt) >= today);
  const earlier = today === null ? [] : chats.filter((c) => Date.parse(c.updatedAt) < today);

  return (
    <nav aria-label="Main" className="flex h-full min-h-0 flex-col gap-1 p-3">
      <button type="button" onClick={newChat} className={item} title={collapsed ? "New chat" : undefined}>
        <PlusIcon className="size-5 shrink-0" />
        {!collapsed && <span>New chat</span>}
        {collapsed && <span className="sr-only">New chat</span>}
      </button>

      {collapsed ? (
        <div className="flex-1" />
      ) : (
        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <h2 className="flex h-10 shrink-0 items-center gap-6 px-3 text-base font-semibold">
            <ChatIcon className="size-5 shrink-0" />
            Chats
          </h2>
          <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
            {chats.length === 0 && <p className="px-3 py-2 text-sm text-muted">No chats yet.</p>}
            <ChatGroup label={today === null ? null : "Today"} chats={recent} pathname={pathname} onNavigate={onNavigate} />
            <ChatGroup label="Earlier" chats={earlier} pathname={pathname} onNavigate={onNavigate} />
          </div>
        </div>
      )}

      <div className="mt-2 flex shrink-0 flex-col gap-1 border-t border-line pt-3">
        <NavLink href="/memory" label="Memory" icon={<MemoryIcon className="size-5 shrink-0" />} {...{ collapsed, pathname, onNavigate }} />
        <NavLink href="/settings" label="Settings" icon={<SettingsIcon className="size-5 shrink-0" />} {...{ collapsed, pathname, onNavigate }} />
        {person.isAdmin && (
          <NavLink href="/admin" label="Admin" icon={<ShieldIcon className="size-5 shrink-0" />} {...{ collapsed, pathname, onNavigate }} />
        )}
      </div>
    </nav>
  );
}

function NavLink(props: {
  href: string;
  label: string;
  icon: ReactNode;
  collapsed: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = props.pathname === props.href || props.pathname.startsWith(`${props.href}/`);
  return (
    <Link
      href={props.href}
      onClick={props.onNavigate}
      aria-current={active ? "page" : undefined}
      title={props.collapsed ? props.label : undefined}
      className={`${item} ${active ? "bg-raised font-medium" : ""}`}
    >
      {props.icon}
      {props.collapsed ? <span className="sr-only">{props.label}</span> : <span>{props.label}</span>}
    </Link>
  );
}

function ChatGroup(props: {
  label: string | null;
  chats: ChatSummary[];
  pathname: string;
  onNavigate?: () => void;
}) {
  if (props.chats.length === 0) return null;
  return (
    <section className="mb-2">
      {props.label && <h3 className="px-3 pt-2 pb-1 text-xs font-medium text-muted">{props.label}</h3>}
      <ul className="flex flex-col gap-0.5">
        {props.chats.map((chat) => (
          <ChatRow key={chat.id} chat={chat} active={props.pathname === `/c/${chat.id}`} onNavigate={props.onNavigate} />
        ))}
      </ul>
    </section>
  );
}

function ChatRow({ chat, active, onNavigate }: { chat: ChatSummary; active: boolean; onNavigate?: () => void }) {
  const { patchChat, removeChat, startNewChat } = useApp();
  const router = useRouter();
  const [title, setTitle] = useState<string | null>(null); // not null while renaming
  const [confirming, setConfirming] = useState(false);

  async function rename() {
    const next = (title ?? "").trim();
    setTitle(null);
    if (!next || next === chat.title) return;
    try {
      const saved = await sendJson<{ chat: ChatSummary }>(`/api/chats/${chat.id}`, "PATCH", { title: next });
      patchChat(saved.chat);
    } catch {
      // The old title stays.
    }
  }

  async function remove() {
    try {
      await sendJson(`/api/chats/${chat.id}`, "DELETE");
    } catch {
      return;
    }
    removeChat(chat.id);
    if (active) {
      startNewChat();
      router.push("/");
    }
  }

  if (title !== null) {
    return (
      <li>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void rename();
          }}
        >
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === "Escape") setTitle(null);
            }}
            aria-label={`New title for ${chat.title}`}
            maxLength={MAX_TITLE_CHARS}
            autoFocus
            className="h-10 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-sm text-fg outline-none focus:border-fg/60 pointer-coarse:h-11"
          />
        </form>
      </li>
    );
  }

  return (
    <li className={`group relative flex items-center rounded-[10px] hover:bg-raised ${active ? "bg-raised" : ""}`}>
      <Link
        href={`/c/${chat.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className="flex h-10 min-w-0 flex-1 items-center rounded-[10px] pr-1 pl-3 text-sm pointer-coarse:h-11"
      >
        <span className={`truncate ${active ? "font-medium" : ""}`}>{chat.title}</span>
      </Link>
      <Popover
        label={`Actions for ${chat.title}`}
        align="end"
        className={`shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 ${active ? "opacity-100" : ""}`}
        trigger={(props) => (
          <button
            type="button"
            {...props}
            onClick={(event) => {
              setConfirming(false);
              props.onClick?.(event);
            }}
            aria-label={`Actions for ${chat.title}`}
            className="hit-44 flex size-8 items-center justify-center rounded-full text-muted hover:bg-line-strong hover:text-fg"
          >
            <MoreIcon className="size-5" />
          </button>
        )}
      >
        {(close) =>
          confirming ? (
            <>
              <p className="px-3 pt-2 pb-1 text-sm text-muted">Delete this chat?</p>
              <MenuItem
                danger
                icon={<TrashIcon className="size-5" />}
                onClick={() => {
                  close();
                  void remove();
                }}
              >
                Delete
              </MenuItem>
              <MenuItem onClick={close}>Cancel</MenuItem>
            </>
          ) : (
            <>
              <MenuItem
                icon={<PencilIcon className="size-5" />}
                onClick={() => {
                  close();
                  setTitle(chat.title);
                }}
              >
                Rename
              </MenuItem>
              <MenuItem icon={<TrashIcon className="size-5" />} onClick={() => setConfirming(true)}>
                Delete
              </MenuItem>
            </>
          )
        }
      </Popover>
    </li>
  );
}
