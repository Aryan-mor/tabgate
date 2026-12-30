import type { ReactNode } from "react";

export const Section = ({ children, title }: { children: ReactNode; title: string }) => (
  <section className="section">
    <h2>{title}</h2>
    {children}
  </section>
);
