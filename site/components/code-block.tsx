import type { ReactNode } from "react";
import { CopyButton } from "./copy-button";

type Props = {
  icon: "terminal" | "file-code";
  title: string;
  copyLabel: string;
  /** One entry per line; an empty string renders a blank line. */
  lines: ReactNode[];
  numbered?: boolean;
  /** Overrides the copied text, which otherwise comes from the rendered lines. */
  copy?: string;
};

export function CodeBlock({ icon, title, copyLabel, lines, numbered, copy }: Props) {
  return (
    <div className="code">
      <div className="code__header">
        <img src={`/assets/icons/${icon}.svg`} width={14} height={14} alt="" />
        <span className="code__title">{title}</span>
        <CopyButton label={copyLabel} text={copy} />
      </div>
      <pre className={`code__content code__content--padded${numbered ? " code__content--numbered" : ""}`}>
        {lines.map((line, i) => (
          <code key={i} className="code__line">
            {line === "" ? " " : line}
          </code>
        ))}
      </pre>
    </div>
  );
}
