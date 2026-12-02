"use client";

import { isValidElement, memo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/*
 * ural's answers are Markdown (PLAN.md section 6). Three rules keep rendering
 * them safe and private:
 *
 * - Raw HTML in an answer is shown as text, never run (react-markdown's default).
 * - Links open in a new tab and only if they are http(s).
 * - Images are never loaded: the browser must not contact other sites
 *   (PLAN.md hard rule 8), so an image becomes a plain link.
 */

const isWeb = (href: unknown): href is string =>
  typeof href === "string" && /^https?:\/\//i.test(href);

function CodeBlock({ children }: { children: ReactNode }) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const className = isValidElement<{ className?: string }>(children)
    ? (children.props.className ?? "")
    : "";
  const language = /language-([\w+#.-]+)/.exec(className)?.[1];

  async function copy() {
    try {
      await navigator.clipboard.writeText(pre.current?.textContent ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused: the text can still be selected by hand.
    }
  }

  return (
    <div className="answer-code">
      <div className="answer-code-head">
        <span>{language ?? "code"}</span>
        <button type="button" onClick={copy} className="hit-44" aria-live="polite">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre ref={pre}>{children}</pre>
    </div>
  );
}

const components: Components = {
  a({ href, children }) {
    if (!isWeb(href)) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
  img({ src, alt }) {
    if (!isWeb(src)) return alt ? <span>{alt}</span> : null;
    return (
      <a href={src} target="_blank" rel="noopener noreferrer nofollow">
        {alt || "image"}
      </a>
    );
  },
  pre({ children }) {
    return <CodeBlock>{children}</CodeBlock>;
  },
  table({ children }) {
    return (
      <div className="answer-table">
        <table>{children}</table>
      </div>
    );
  },
};

const plugins = [remarkGfm];

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="answer">
      <ReactMarkdown remarkPlugins={plugins} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
