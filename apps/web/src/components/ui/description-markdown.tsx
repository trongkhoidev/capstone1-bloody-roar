import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function DescriptionMarkdown({ children }: { children: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      disallowedElements={["img"]}
      unwrapDisallowed
      components={{ a: ({ node: _node, children: text, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer nofollow">{text}</a> }}
    >
      {children}
    </Markdown>
  );
}
