import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { normalizeAIContent } from "@/services/ai/aiResponse";

function safeHref(href) {
  if (!href) return undefined;
  if (href.startsWith("#") || href.startsWith("/") || href.startsWith("mailto:")) return href;

  try {
    const url = new URL(href);
    return ["http:", "https:"].includes(url.protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}

function markdownText(content) {
  const normalized = normalizeAIContent(content);
  if (typeof normalized === "string") return normalized;
  if (normalized === null || normalized === undefined) return "";
  return JSON.stringify(normalized, null, 2);
}

const components = {
  h1: ({ children }) => <h1 className="mb-2 mt-4 break-words text-lg font-black leading-tight text-foreground first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mb-2 mt-4 break-words text-base font-bold leading-snug text-foreground first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mb-1.5 mt-3 break-words text-sm font-bold leading-snug text-foreground first:mt-0">{children}</h3>,
  p: ({ children }) => <p className="my-2 break-words text-sm leading-relaxed text-foreground/85 first:mt-0 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-bold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic text-foreground/80">{children}</em>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 text-sm text-foreground/85">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 text-sm text-foreground/85">{children}</ol>,
  li: ({ children }) => <li className="break-words pl-0.5 leading-relaxed">{children}</li>,
  blockquote: ({ children }) => <blockquote className="my-3 border-l-4 border-next-pink/50 bg-next-pink/5 px-3 py-1 text-foreground/75">{children}</blockquote>,
  hr: () => <hr className="my-4 border-0 border-t border-border" />,
  pre: ({ children }) => <pre className="my-3 max-w-full overflow-x-auto rounded-xl border border-border bg-background/70 p-3 text-xs leading-relaxed text-foreground">{children}</pre>,
  code: ({ className, children }) => (
    <code className={className || "rounded bg-foreground/10 px-1.5 py-0.5 font-mono text-[0.9em] text-foreground"}>
      {children}
    </code>
  ),
  a: ({ href, children }) => {
    const safe = safeHref(href);
    if (!safe) return <span>{children}</span>;
    return <a href={safe} rel="noopener noreferrer" className="break-all font-medium text-next-pink underline underline-offset-2">{children}</a>;
  },
  table: ({ children }) => (
    <div data-ai-table-container className="my-3 max-w-full overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[36rem] table-auto border-collapse text-left text-xs text-foreground">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-foreground/10 text-foreground">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
  tr: ({ children }) => <tr className="even:bg-foreground/[0.035]">{children}</tr>,
  th: ({ children }) => <th className="border-r border-border px-3 py-2 align-top font-bold last:border-r-0">{children}</th>,
  td: ({ children }) => <td className="max-w-[24rem] whitespace-normal break-words border-r border-border px-3 py-2 align-top leading-relaxed last:border-r-0">{children}</td>,
  img: ({ alt }) => alt ? <span className="text-muted-foreground">{alt}</span> : null,
};

export function AIMessageContent({ content, className = "" }) {
  return (
    <div data-ai-message-content className={`min-w-0 max-w-full ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {markdownText(content)}
      </ReactMarkdown>
    </div>
  );
}

export default AIMessageContent;
