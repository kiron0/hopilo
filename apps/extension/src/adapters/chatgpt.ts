import type { WebAdapter } from "./common";

const TURN = "[data-message-author-role], [data-message-role]";

const roleOf = (el: Element): "user" | "assistant" | null => {
  const role = el.getAttribute("data-message-author-role") ?? el.getAttribute("data-message-role");
  return role === "user" || role === "assistant" ? role : null;
};

export const chatgpt: WebAdapter = {
  id: "chatgpt",
  version: "1",
  hosts: ["chatgpt.com", "chat.openai.com"],
  messages(doc) {
    const all = Array.from(doc.querySelectorAll(TURN));
    const top = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    return top.flatMap((el) => {
      const role = roleOf(el);
      return role ? [{ el, role }] : [];
    });
  },
  body(el, role) {
    if (role === "assistant") {
      return el.querySelector(".markdown, [data-assistant-markdown]") ?? el;
    }
    return el.querySelector(".whitespace-pre-wrap, [data-user-message-copy], [data-user-message-bubble]") ?? el;
  },
  composer(doc) {
    return (
      doc.querySelector<HTMLElement>("#prompt-textarea[contenteditable='true']") ??
      doc.querySelector<HTMLElement>("#prompt-textarea") ??
      doc.querySelector<HTMLElement>("form textarea") ??
      doc.querySelector<HTMLElement>("form [contenteditable='true']")
    );
  },
  title(doc) {
    const raw = doc.title.replace(/\s*[-|]\s*ChatGPT\s*$/i, "").trim();
    return /^ChatGPT$/i.test(raw) ? "" : raw;
  },
};
