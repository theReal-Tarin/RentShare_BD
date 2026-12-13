
"use client";

import { auth } from "../lib/firebase";
import {
  useState,
  type FormEvent,
} from "react";

import {
  Sparkles,
  Send,
  Bot,
  UserRound,
  House,
  MapPin,
  Search,
  RotateCcw,
} from "lucide-react";


type Property = {
  id: string;
  title: string;
  district: string;
  area: string;
  type: string;
  rent: number;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  properties?: Property[];
  limited?: boolean;
};

const suggestions = [
  {
    mode: "search" as const,
    text: "Find a flat in Savar under 8000 BDT",
  },
  {
    mode: "advice" as const,
    text: "How should two roommates split utility bills?",
  },
  {
    mode: "advice" as const,
    text: "How can students reduce monthly living expenses?",
  },
  {
    mode: "advice" as const,
    text: "ভালো রুমমেট খুঁজতে কী কী বিবেচনা করা উচিত?",
  },
];

export default function AIAssistant() {
  const [messages, setMessages] =
    useState<Message[]>([]);

  const [question, setQuestion] =
    useState("");

  const [mode, setMode] =
    useState<"search" | "advice">("advice");

  const [consent, setConsent] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  async function ask(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const text = question.trim();

    if (!text || busy || !consent) {
      return;
    }

    setBusy(true);
    setError("");
    setQuestion("");

    setMessages((old) => [
      ...old,
      {
        id: crypto.randomUUID(),
        role: "user",
        text,
      },
    ]);

    try {
      const user = auth.currentUser;

      if (!user) {
        throw new Error(
          "Please sign in first."
        );
      }

      const token = await user.getIdToken();

      const response = await fetch(
        "/api/ai",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            question: text,
            mode,
            consent,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ??
            "AI request failed."
        );
      }

      setMessages((old) => [
        ...old,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: result.answer,
          properties:
            result.properties ?? [],
          limited: result.limited,
        },
      ]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to AI."
      );

      setQuestion(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      id="ai-assistant"
      className="space-y-6 border-t border-[var(--border)] pt-8"
    >
      <div className="flex items-center gap-3">
        <Sparkles size={32} />

        <div>
          <h2 className="text-3xl font-bold">
            RentShare AI
          </h2>

          <p className="opacity-70">
            Your intelligent shared-living assistant.
          </p>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--background)] p-4">

        <p className="text-sm font-semibold">
          Powered by Groq · Adult tester preview
        </p>

        <p className="text-sm opacity-75">
          AI answers may contain mistakes.
          Do not enter names, contact details,
          private addresses, passwords, or
          confidential financial information.
          Your questions are processed by Groq.
Do not submit sensitive information.
Requests may be retained in limited
circumstances for service reliability
and abuse monitoring.
        </p>

        <label className="flex items-start gap-3 text-sm">

          <input
            type="checkbox"
            checked={consent}
            onChange={(e) =>
              setConsent(e.target.checked)
            }
            disabled={busy}
            style={{
              width: 18,
              margin: 0,
              flexShrink: 0,
            }}
          />

          <span>
            I am at least 18 years old,
            understand this notice and agree
            to submit non-personal questions
to Groq.
          </span>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">

        <button
          disabled={busy}
          onClick={() => setMode("advice")}
          className={
            "flex items-center justify-center gap-2 rounded-xl border p-3 " +
            (mode === "advice"
              ? "border-[#32664A] bg-[#32664A] text-white"
              : "border-[var(--border)]")
          }
        >
          <Sparkles size={18} />
          Ask AI
        </button>

        <button
          disabled={busy}
          onClick={() => setMode("search")}
          className={
            "flex items-center justify-center gap-2 rounded-xl border p-3 " +
            (mode === "search"
              ? "border-[#32664A] bg-[#32664A] text-white"
              : "border-[var(--border)]")
          }
        >
          <Search size={18} />
          Find property
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[var(--border)]">

        <div className="flex items-center justify-between border-b border-[var(--border)] p-4">

          <div className="flex items-center gap-2">
            <Bot size={23} />

            <span className="font-semibold">
              RentShare Assistant
            </span>
          </div>

          <button
            disabled={busy}
            title="Clear conversation"
            aria-label="Clear conversation"
            onClick={() => {
              setMessages([]);
              setQuestion("");
              setError("");
            }}
            className="rounded-lg border border-[var(--border)] p-2"
          >
            <RotateCcw size={18} />
          </button>
        </div>

        <div className="max-h-[650px] min-h-[350px] space-y-5 overflow-y-auto p-4">

          {messages.length === 0 && (
            <div className="space-y-5 py-5">

              <Sparkles
                size={45}
                className="mx-auto text-[var(--accent)]"
              />

              <h3 className="text-center text-2xl font-bold">
                How can I help you today?
              </h3>

              <div className="grid gap-3 md:grid-cols-2">
                {suggestions.map((item) => (
                  <button
                    key={item.text}
                    onClick={() => {
                      setMode(item.mode);
                      setQuestion(item.text);
                    }}
                    className="rounded-xl border border-[var(--border)] bg-[var(--background)] p-4 text-left text-sm"
                  >
                    {item.text}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message) => (
            <article
              key={message.id}
              className={
                "flex gap-3 " +
                (message.role === "user"
                  ? "justify-end"
                  : "justify-start")
              }
            >
              {message.role === "assistant" && (
                <Bot
                  size={25}
                  className="mt-2 shrink-0"
                />
              )}

              <div
                className={
                  "max-w-[88%] space-y-3 rounded-2xl p-4 " +
                  (message.role === "user"
                    ? "bg-[#32664A] text-white"
                    : "border border-[var(--border)] bg-[var(--background)]")
                }
              >
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                  {message.text}
                </p>

                {message.properties?.map(
                  (property) => (
                    <div
                      key={property.id}
                      className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
                    >
                      <div className="flex items-center gap-2">
                        <House size={20} />

                        <h4 className="font-bold">
                          {property.title}
                        </h4>
                      </div>

                      <p className="flex items-center gap-2 text-xs opacity-70">
                        <MapPin size={15} />
                        {property.area},{" "}
                        {property.district}
                      </p>

                      <p className="text-sm">
                        {property.type}
                      </p>

                      <p className="text-lg font-bold text-[var(--accent)]">
                        ৳{property.rent.toLocaleString()}
                        {" / month"}
                      </p>
                    </div>
                  )
                )}

                {!!message.properties?.length && (
                  <p className="text-xs opacity-70">
                    Visit the property marketplace
                    to send a rental request.
                  </p>
                )}

                {message.limited && (
                  <p className="text-xs opacity-70">
                    Search examined up to 100
                    available listings.
                    Other listings may exist.
                  </p>
                )}
              </div>

              {message.role === "user" && (
                <UserRound
                  size={23}
                  className="mt-2 shrink-0"
                />
              )}
            </article>
          ))}

          {busy && (
            <div
              role="status"
              className="flex animate-pulse items-center gap-3"
            >
              <Sparkles size={22} />

              <p className="text-sm">
                RentShare AI is thinking...
              </p>
            </div>
          )}
        </div>

        {error && (
          <p
            role="alert"
            className="border-t border-[var(--border)] p-4 text-sm"
          >
            {error}
          </p>
        )}

        <form
          onSubmit={ask}
          className="space-y-2 border-t border-[var(--border)] p-4"
        >
          <div className="flex items-end gap-3">

            <textarea
              value={question}
              onChange={(e) =>
                setQuestion(e.target.value)
              }
              disabled={busy}
              maxLength={1500}
              rows={3}
              placeholder={
                mode === "search"
                  ? "Describe the property you need..."
                  : "Ask about shared living..."
              }
              className="min-w-0 flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] p-3"
            />

            <button
              type="submit"
              aria-label="Send question"
              disabled={
                busy ||
                !question.trim() ||
                !consent
              }
              className="rounded-xl bg-[#32664A] p-4 text-white disabled:opacity-40"
            >
              <Send size={22} />
            </button>
          </div>

          <p className="text-right text-xs opacity-60">
            {question.length}/1500
          </p>
        </form>
      </div>

      <p className="text-center text-xs opacity-70">
        AI-generated guidance may be inaccurate.
        Each question is processed independently.
      </p>
    </section>
  );
}
