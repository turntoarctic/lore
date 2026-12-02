import { useRef, useState } from "react";
import { chatStream } from "./api";
import type { Citation } from "../../contracts";

interface ToolStep {
  name: string;
  args?: Record<string, unknown>;
  result?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools: ToolStep[];
  citations: Citation[];
}

let nextId = 0;
const newId = () => `msg-${++nextId}`;

export default function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [useRag, setUseRag] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const updateLast = (fn: (m: ChatMessage) => ChatMessage) =>
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;
    setError(null);
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: newId(), role: "user", content: text, tools: [], citations: [] },
      { id: newId(), role: "assistant", content: "", tools: [], citations: [] },
    ]);
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await chatStream(
        { message: text, conversation_id: conversationId, use_rag: useRag },
        {
          onToken: (content) => updateLast((m) => ({ ...m, content: m.content + content })),
          onToolCall: (name, args) =>
            updateLast((m) => ({ ...m, tools: [...m.tools, { name, args }] })),
          onToolResult: (name, content) =>
            updateLast((m) => ({
              ...m,
              tools: m.tools.map((t) =>
                t.name === name && t.result === undefined ? { ...t, result: content } : t,
              ),
            })),
          onCitations: (sources) => updateLast((m) => ({ ...m, citations: sources })),
          onDone: (cid) => setConversationId(cid ?? null),
          onError: (detail) => setError(detail),
        },
        controller.signal,
      );
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div className="rounded-lg border border-red-900 bg-red-950/60 px-3 py-2 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="min-h-[60vh] max-h-[70vh] space-y-4 overflow-y-auto rounded-xl border border-gray-800 bg-gray-900/40 p-4">
        {messages.length === 0 && (
          <div className="flex h-full items-center justify-center py-24 text-gray-500">
            开始你的第一条消息
          </div>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
                m.role === "user"
                  ? "bg-blue-600 text-white"
                  : "bg-gray-800 text-gray-100"
              }`}
            >
              {m.role === "assistant" &&
                m.tools.map((t, i) => (
                  <div
                    key={i}
                    className="mb-2 rounded-lg bg-gray-900/70 px-2 py-1 text-xs text-gray-400"
                  >
                    <span className="text-amber-400">调用工具 {t.name}</span>
                    {t.result !== undefined && (
                      <span className="ml-2 break-all">
                        {t.result.length > 120 ? `${t.result.slice(0, 120)}…` : t.result}
                      </span>
                    )}
                  </div>
                ))}
              {m.role === "assistant" && m.content === "" && streaming && (
                <span className="animate-pulse text-gray-500">正在思考…</span>
              )}
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              {m.role === "assistant" && m.citations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.citations.map((c, i) => (
                    <span
                      key={i}
                      title={c.snippet}
                      className="cursor-help rounded-full bg-cyan-900/60 px-2 py-0.5 text-xs text-cyan-300"
                    >
                      {c.filename} · {c.score.toFixed(2)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="flex items-center gap-3"
      >
        <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm text-gray-400">
          <input
            type="checkbox"
            checked={useRag}
            onChange={(e) => setUseRag(e.target.checked)}
            className="accent-blue-500"
          />
          知识库检索
        </label>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="输入消息，回车发送…"
          className="min-w-0 flex-1 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm outline-none focus:border-blue-500"
        />
        {streaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="shrink-0 rounded-lg bg-red-600 px-4 py-2 text-sm hover:bg-red-500"
          >
            停止
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm hover:bg-blue-500 disabled:opacity-40"
          >
            发送
          </button>
        )}
      </form>
    </div>
  );
}
