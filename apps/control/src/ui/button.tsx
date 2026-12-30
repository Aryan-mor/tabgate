import type { ReactNode } from "react";

interface ButtonProps {
  children: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  /** For what takes something away. */
  tone?: "danger" | "plain";
}

export const Button = ({ children, disabled = false, onClick, tone = "plain" }: ButtonProps) => (
  <button className={`button ${tone}`} disabled={disabled} onClick={onClick} type="button">
    {children}
  </button>
);
