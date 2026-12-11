import type { ReactNode } from "react";

export default function PanelTemplate({ children }: { children: ReactNode }) {
  return <div className="panel-route">{children}</div>;
}
