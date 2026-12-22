import type { ReactNode } from "react";

/** Icon sets exported from Figma: `sc` for the showcase stage, `tl` for the tool cards. */
type IconSet = "sc" | "tl";

const BP_SIZE = { sc: 8.65385, tl: 8.25 };
const DOT_SIZE = { sc: 3.46154, tl: 3.3 };
const HEAD_BTN_SIZE = { sc: 17.3077, tl: 16.5 };
const CHEVRON_SIZE = { sc: 9.51923, tl: 9.075 };

function Icon({ set, name, size, className }: { set: IconSet; name: string; size: number; className?: string }) {
  return (
    <img className={className} src={`/assets/icons/${set}-${name}.svg`} width={size} height={size} alt="" />
  );
}

export function Breakpoints({ set }: { set: IconSet }) {
  const bp = (name: string, on = false) => (
    <span className={`dt-bp${on ? " is-on" : ""}`}>
      <Icon set={set} name={name} size={BP_SIZE[set]} />
    </span>
  );
  return (
    <div className="dt-bps">
      {bp("monitor", true)}
      {bp("laptop")}
      <Icon set={set} name="dot" size={DOT_SIZE[set]} className="dt-bps__dot" />
      {bp("tablet")}
      {bp("phone")}
    </div>
  );
}

export function Chevron({ set }: { set: IconSet }) {
  return <Icon set={set} name="chevron" size={CHEVRON_SIZE[set]} />;
}

export function PanelHead({
  set,
  title,
  buttons = ["minimize", "close"],
}: {
  set: IconSet;
  title: string;
  buttons?: [string, string];
}) {
  return (
    <div className="dt-head">
      <span className="dt-badge">{title}</span>
      <span className="dt-head__btns">
        {buttons.map((name) => (
          <Icon key={name} set={set} name={name} size={HEAD_BTN_SIZE[set]} className="dt-icon-btn" />
        ))}
      </span>
    </div>
  );
}

export function Filter({ chips, on }: { chips: string[]; on: string }) {
  return (
    <span className="dt-filter">
      {chips.map((chip) => (
        <span key={chip} className={`dt-chip${chip === on ? " is-on" : ""}`}>
          {chip}
        </span>
      ))}
    </span>
  );
}

export function Item({ dim, children }: { dim: string; children: ReactNode }) {
  return (
    <div className="dt-item">
      <span className="dt-row">
        <span className="dt-dim">{dim}</span>  {children}
      </span>
      <span className="dt-x">×</span>
    </div>
  );
}

export function Control({ label, value, changed }: { label: string; value: string; changed?: boolean }) {
  return (
    <div className="dt-control">
      <span>{label}</span>
      <span className={`dt-select${changed ? " dt-change" : ""}`}>
        {value}
        <Chevron set="sc" />
      </span>
    </div>
  );
}

export function Group({ label }: { label: string }) {
  return (
    <div className="dt-group">
      <span>{label}</span>
      <Chevron set="tl" />
    </div>
  );
}
