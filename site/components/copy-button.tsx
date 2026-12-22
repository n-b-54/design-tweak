"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  label: string;
  /** Text to copy. Without it, the button copies the `.code__line` rows of its code block. */
  text?: string;
  floating?: boolean;
  iconSrc?: string;
};

export function CopyButton({ label, text, floating, iconSrc = "/assets/icons/copy.svg" }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(button: HTMLButtonElement) {
    const value =
      text ??
      [...(button.closest(".code")?.querySelectorAll(".code__line") ?? [])]
        .map((line) => (line.textContent ?? "").trimEnd())
        .join("\n");
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      className={`icon-button${floating ? " icon-button--floating" : ""}${copied ? " is-copied" : ""}`}
      type="button"
      aria-label={label}
      onClick={(e) => copy(e.currentTarget)}
    >
      <img src={iconSrc} width={12} height={12} alt="" />
      <span className="visually-hidden" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </button>
  );
}
