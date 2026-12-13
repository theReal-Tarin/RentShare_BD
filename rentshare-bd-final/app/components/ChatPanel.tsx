
"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  collection,
  doc,
  addDoc,
  updateDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  type Timestamp,
} from "firebase/firestore";

import {
  MessagesSquare,
  MessageCircle,
  Send,
  House,
  UsersRound,
  Wrench,
} from "lucide-react";

import { db } from "../lib/firebase";

type Conversation = {
  id: string;
  kind: "rental" | "roommate" | "service";

  endAtMs?: number | null;
  members: string[];
  initiatorId: string;
  recipientId: string;
  label: string;
  status: "pending" | "active" | "closed";
};

type Message = {
  id: string;
  senderId: string;
  text: string;
  createdAt: Timestamp | null;
};

function visibleConversationStatus(
  chat: Conversation,
  now: number | null
): Conversation["status"] {

  if (
    chat.kind !== "service" ||
    chat.status !== "active"
  ) {
    return chat.status;
  }

  // On-demand arrangements have no scheduled expiry.

  if (chat.endAtMs === null) {
    return "active";
  }

  // Fail closed for invalid recurring service dates.

  if (
    typeof chat.endAtMs !== "number" ||
    !Number.isSafeInteger(chat.endAtMs) ||
    chat.endAtMs <= 0
  ) {
    return "closed";
  }

  if (
    now !== null &&
    now >= chat.endAtMs
  ) {
    return "closed";
  }

  return "active";
}

export default function ChatPanel({
  uid,
  selectedId,
  onSelect,
}: {
  uid: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const inbox = useRef<HTMLHeadingElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  function selectConversation(id: string | null) {
    onSelect(id);
    requestAnimationFrame(() => {
      const target = id ? thread.current : inbox.current;
      target?.focus();
    });
  }

  const [conversations, setConversations] =
    useState<Conversation[]>([]);

  const [now, setNow] =
    useState<number | null>(null);

  useEffect(() => {

    const updateClock = () => {
      setNow(Date.now());
    };

    const initial =
      window.setTimeout(updateClock, 0);

    const interval =
      window.setInterval(updateClock, 15000);

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };

  }, []);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query(
      collection(db, "conversations"),
      where("members", "array-contains", uid),
      limit(100)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setConversations(
          snapshot.docs.map((item) => ({
            ...item.data(),
            id: item.id,
          })) as Conversation[]
        );

        setError("");
        setLoading(false);
      },
      () => {
        setConversations([]);
        setError("Unable to load conversations.");
        setLoading(false);
      }
    );
  }, [uid]);

  return (
    <section
      id="messages"
      className="scroll-mt-6 space-y-5 border-t border-[var(--border)] pt-8"
    >
      <div className="flex items-center gap-3">
        <MessagesSquare size={30} />

        <div>
          <h2 className="text-3xl font-bold">
            Messages
          </h2>

          <p className="opacity-70">
            Stay connected with your people.
          </p>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 overflow-hidden rounded-2xl border border-[var(--border)] md:grid-cols-[260px_minmax(0,1fr)]">

        <aside className={(selectedId ? "hidden md:block " : "") +
          "min-w-0 max-h-[560px] overflow-y-auto border-b border-[var(--border)] p-3 md:border-r md:border-b-0"}>

          <h3 ref={inbox} tabIndex={-1} className="mb-4 font-bold">
            Conversations
          </h3>

          {loading ? (
            <p>Loading messages...</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : conversations.length === 0 ? (
            <p className="p-3 text-sm opacity-70">
              No conversations yet. Start from a
              rental request, roommate match or
              accepted service arrangement.
            </p>
          ) : (
            conversations.map((chat) => (
              <button
                key={chat.id}
                type="button"
                aria-current={selectedId === chat.id ? "true" : undefined}
                onClick={() => selectConversation(chat.id)}
                className={
                  "mb-2 flex w-full items-center gap-3 rounded-xl border p-3 text-left " +
                  (selectedId === chat.id
                    ? "border-[#52977A] bg-[var(--background)]"
                    : "border-[var(--border)]")
                }
              >
                {chat.kind === "rental" ? (
                  <House size={22} className="shrink-0" />

                ) : chat.kind === "service" ? (

                  <Wrench
                    size={22}
                    className="shrink-0"
                  />

                ) : (
                  <UsersRound
                    size={22}
                    className="shrink-0"
                  />
                )}

                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {chat.label}
                  </p>

                  <p className="text-xs capitalize opacity-70">
                    {chat.kind} · {
                      visibleConversationStatus(
                        chat,
                        now
                      )
                    }
                  </p>
                </div>
              </button>
            ))
          )}
        </aside>

        {selectedId ? (
          <div ref={thread} tabIndex={-1} role="region" aria-label="Selected conversation" className="min-w-0">
            <button
              type="button"
              className="m-3 min-h-11 rounded-xl border border-[var(--accent)] px-3 text-sm md:hidden"
              onClick={() => selectConversation(null)}
            >
              Back to conversations
            </button>
            <MessageThread
              key={selectedId}
              uid={uid}
              conversationId={selectedId}
              now={now}
            />
          </div>
        ) : (
          <div className="hidden min-h-[430px] flex-col items-center justify-center p-8 text-center md:flex">
            <MessageCircle
              size={48}
              className="mb-4 opacity-50"
            />

            <h3 className="text-xl font-bold">
              Your conversations live here
            </h3>

            <p className="mt-2 text-sm opacity-70">
              Select a conversation to get started.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function MessageThread({
  uid,
  conversationId,
  now,
}: {
  uid: string;
  conversationId: string;
  now: number | null;
}) {
  const [chat, setChat] =
    useState<Conversation | null>(null);

  const [messages, setMessages] =
    useState<Message[]>([]);

  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accessError, setAccessError] = useState("");
  const [loading, setLoading] = useState(true);

  const history = useRef<HTMLDivElement>(null);

  const status = chat

    ? visibleConversationStatus(
        chat,
        now
      )

    : "closed";

  useEffect(() => {
    return onSnapshot(
      doc(db, "conversations", conversationId),
      (snapshot) => {
        if (snapshot.exists()) {
          setChat({
            ...snapshot.data(),
            id: snapshot.id,
          } as Conversation);

          setAccessError("");
        } else {
          setChat(null);
          setAccessError("Conversation not found.");
        }
      },
      () => {
        setChat(null);
        setMessages([]);
        setAccessError("Conversation unavailable.");
      }
    );
  }, [conversationId]);

  useEffect(() => {
    const q = query(
      collection(
        db,
        "conversations",
        conversationId,
        "messages"
      ),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    return onSnapshot(
      q,
      (snapshot) => {
        setMessages(
          snapshot.docs
            .map((item) => ({
              ...item.data(),
              id: item.id,
            }) as Message)
            .reverse()
        );

        setLoading(false);
      },
      () => {
        setMessages([]);
        setError("Unable to load message history.");
        setLoading(false);
      }
    );
  }, [conversationId]);

  useEffect(() => {
    // Keep new messages inside their own scroll area. A background update
    // must never pull the whole dashboard away from the current screen.
    const list = history.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, status]);

  async function changeStatus(
    status: "active" | "closed"
  ) {
    setBusy(true);
    setError("");

    try {
      await updateDoc(
        doc(db, "conversations", conversationId),
        { status }
      );
    } catch {
      setError("Unable to update conversation.");
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const message = text.trim();

    if (
      busy ||
      !message ||
      message.length > 2000 ||
      status !== "active" ||
      (
        chat?.kind === "service" &&
        visibleConversationStatus(
          chat,
          Date.now()
        ) !== "active"
      )
    ) return;

    setBusy(true);
    setError("");

    try {
      await addDoc(
        collection(
          db,
          "conversations",
          conversationId,
          "messages"
        ),
        {
          senderId: uid,
          text: message,
          createdAt: serverTimestamp(),
        }
      );

      setText(current => current === text ? "" : current);
    } catch {
      setError(
        "Message could not be sent. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  if (accessError) {
    return <p className="p-6">{accessError}</p>;
  }

  if (!chat) {
    return (
      <p className="p-6">
        Opening conversation...
      </p>
    );
  }

  return (
    <div className="flex min-w-0 flex-col">

      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] p-4">

        <div>
          <h3 className="font-bold break-all">
            {chat.label}
          </h3>

          <p className="text-xs capitalize opacity-70">
            {chat.kind} conversation · {status}
          </p>
        </div>

        {status !== "closed" && (
          <button
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Close this conversation? New messages will no longer be allowed."
                )
              ) {
                void changeStatus("closed");
              }
            }}
            className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
          >
            Close conversation
          </button>
        )}
      </header>

      {status === "pending" ? (
        <div className="min-h-[360px] space-y-4 p-6">

          {chat.recipientId === uid ? (
            <>
              <h3 className="text-xl font-bold">
                New roommate invitation
              </h3>

              <p className="opacity-75">
                Accept this invitation to start
                exchanging messages.
              </p>

              <button
                disabled={busy}
                className="primary-button"
                onClick={() =>
                  changeStatus("active")
                }
              >
                Accept invitation
              </button>

              <button
                disabled={busy}
                onClick={() =>
                  changeStatus("closed")
                }
                className="underline"
              >
                Decline invitation
              </button>
            </>
          ) : (
            <>
              <h3 className="text-xl font-bold">
                Invitation sent
              </h3>

              <p className="opacity-75">
                You can send messages after your
                roommate accepts the invitation.
              </p>
            </>
          )}
        </div>
      ) : (
        <div ref={history} role="log" aria-label="Conversation history" className="h-[min(360px,48dvh)] space-y-3 overflow-y-auto p-4">

          {loading ? (
            <p>Loading message history...</p>
          ) : messages.length === 0 ? (
            <p className="py-10 text-center text-sm opacity-70">
              No messages yet.
              {status === "active" &&
                " Say hello!"}
            </p>
          ) : (
            messages.map((message) => {
              const mine =
                message.senderId === uid;

              return (
                <div
                  key={message.id}
                  className={
                    "flex " +
                    (mine
                      ? "justify-end"
                      : "justify-start")
                  }
                >
                  <div
                    className={
                      "max-w-[85%] rounded-2xl px-4 py-3 " +
                      (mine
                        ? "bg-[#32664A] text-white"
                        : "border border-[var(--border)] bg-[var(--background)]")
                    }
                  >
                    <p className="whitespace-pre-wrap break-words text-sm">
                      {message.text}
                    </p>

                    <p className="mt-2 text-[10px] opacity-70">
                      {message.createdAt
                        ? message.createdAt
                            .toDate()
                            .toLocaleString()
                        : "Sending..."}
                    </p>
                  </div>
                </div>
              );
            })
          )}

        </div>
      )}

      {error && (
        <p
          role="alert"
          className="px-4 pb-3 text-sm"
        >
          {error}
        </p>
      )}

      {status === "active" ? (
        <form
          onSubmit={sendMessage}
          className="flex items-end gap-2 border-t border-[var(--border)] p-3"
        >
          <textarea
            aria-label="Message"
            value={text}
            onChange={(e) =>
              setText(e.target.value)
            }
            placeholder="Write a message..."
            maxLength={2000}
            rows={2}
            className="min-w-0 flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
          />

          <button
            type="submit"
            aria-label="Send message"
            disabled={busy || !text.trim()}
            className="rounded-xl bg-[#32664A] p-4 text-white"
          >
            <Send size={20} />
          </button>
        </form>
      ) : status === "closed" ? (
        <p className="border-t border-[var(--border)] p-4 text-center text-sm opacity-70">
          {chat.kind === "service"

            ? "This service conversation is read-only. The arrangement may have ended or the conversation may have been closed."

            : "This conversation is closed."}
        </p>
      ) : null}
    </div>
  );
}
