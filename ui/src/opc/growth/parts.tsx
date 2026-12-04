import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function Panel({
  title,
  icon: Icon,
  action,
  children,
  className = "",
}: {
  title: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"opc-panel growth-panel " + className}>
      <div className="opc-panel-head">
        <h2>
          <Icon size={19} />
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
}) {
  return (
    <div className="opc-empty growth-empty">
      <Icon size={24} />
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
    </div>
  );
}

export function Status({
  active,
  children,
}: {
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={"growth-status" + (active ? " active" : "")}>
      {children}
    </span>
  );
}

export function SourceLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a className="growth-link" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
