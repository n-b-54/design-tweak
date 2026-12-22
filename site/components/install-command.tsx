"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { CopyButton } from "./copy-button";
import { INSTALL, installText, PACKAGE, type PackageManager } from "@/lib/install";

const MANAGERS = Object.keys(INSTALL) as PackageManager[];

export function InstallCommand() {
  const [pm, setPm] = useState<PackageManager>("npm");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const cmd = INSTALL[pm];

  function onKeyDown(e: KeyboardEvent, i: number) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const next = (i + step + MANAGERS.length) % MANAGERS.length;
    tabs.current[next]?.focus();
    setPm(MANAGERS[next]);
  }

  return (
    <div className="install-cmd">
      <div className="tabs" role="tablist" aria-label="Package manager">
        {MANAGERS.map((name, i) => (
          <button
            key={name}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            className="tab"
            role="tab"
            aria-selected={name === pm}
            tabIndex={name === pm ? 0 : -1}
            onClick={() => setPm(name)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="code code--inline">
        <pre className="code__content">
          <code className="code__line">
            <span className="tok-muted">$</span> <span className="tok-fn">{cmd.bin}</span>
            {cmd.verb}
            <span className="tok-const">{cmd.flag}</span> <span className="tok-str">{PACKAGE}</span>
          </code>
        </pre>
        <CopyButton
          label="Copy install command"
          text={installText(pm)}
          floating
          iconSrc="/assets/icons/hero-copy.svg"
        />
      </div>
    </div>
  );
}
