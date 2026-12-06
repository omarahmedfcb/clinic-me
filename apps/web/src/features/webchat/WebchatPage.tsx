import { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { Button } from "../../design-system/Button.tsx";
import { Spinner } from "../../design-system/Spinner.tsx";
import { cx } from "../../lib/cx.ts";
import { sendWebchatMessage } from "./webchat-api.ts";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

const WELCOME =
  "أهلاً! أنا مساعد حجز المواعيد، تقدر تكتبلي بالعربي أو بالإنجليزي عشان نحجز موعدك.\n" +
  "Hi! I'm the appointment booking assistant. Write in Arabic or English, whichever you like.";

const SEND_ERROR = "تعذّر الإرسال، من فضلك حاول تاني. / Could not send that, please try again.";

/** Arabic and its extended block (covers Arabic-script Egyptian/MSA text). Whichever script the
 *  message is actually written in decides its direction -- a conversation can switch language
 *  mid-way, so this is judged per message, not once for the whole page. */
const ARABIC_PATTERN = /[\u0600-\u06FF\u0750-\u077F]/;

function directionOf(text: string): "rtl" | "ltr" {
  return ARABIC_PATTERN.test(text) ? "rtl" : "ltr";
}

/**
 * The web-chat booking prototype -- `/book`, reachable with no login (App.tsx's isWebchatPath()).
 *
 * `ARCHITECTURE.md §12`'s tool registry runs behind `/api/public/webchat/message`; this component
 * is deliberately nothing but a message list and an input, because the LLM's ability to carry the
 * flow is the thing this prototype exists to test, not this page.
 */
export function WebchatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: "assistant", text: WELCOME }]);
  const [input, setInput] = useState("");
  const [sessionId, setSessionId] = useState<string>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send(): Promise<void> {
    const text = input.trim();
    if (!text || sending) return;

    setMessages((previous) => [...previous, { role: "user", text }]);
    setInput("");
    setSending(true);
    setError(undefined);

    try {
      const response = await sendWebchatMessage(sessionId, text);
      setSessionId(response.sessionId);
      setMessages((previous) => [...previous, { role: "assistant", text: response.reply }]);
    } catch {
      setError(SEND_ERROR);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-dvh justify-center bg-surface-page sm:p-4" data-testid="webchat-frame">
    <div className="flex min-h-dvh w-full max-w-2xl flex-col overflow-hidden bg-surface-raised shadow-card sm:h-[calc(100dvh-2rem)] sm:min-h-0 sm:rounded-card">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <MessageCircle size={22} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-primary" />
        <h1 className="font-heading text-base font-bold text-ink">حجز موعد / Book an appointment</h1>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.map((message, index) => (
          <div key={index} className={cx("flex", message.role === "user" ? "justify-end" : "justify-start")}>
            <div
              dir={directionOf(message.text)}
              className={cx(
                "max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm",
                message.role === "user" ? "bg-primary text-white" : "bg-surface-sunken text-ink",
              )}
            >
              {message.text}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <Spinner size="sm" />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && <p className="px-4 pb-2 text-sm text-danger">{error}</p>}

      <form
        className="flex items-center gap-2 border-t border-border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          dir={directionOf(input)}
          className="min-w-0 flex-1 rounded-full border border-border-strong bg-surface-sunken px-4 py-2.5 text-sm text-ink outline-none focus:border-primary"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="اكتب رسالتك... / Type a message..."
          disabled={sending}
        />
        <Button type="submit" disabled={sending || input.trim().length === 0}>
          إرسال / Send
        </Button>
      </form>
    </div>
    </div>
  );
}
