import { useId, useState } from "react";
import { Button } from "../ui/button";

interface AccountsFormProps {
  accounts: readonly string[];
  onSave: (accounts: string[]) => void;
}

export const AccountsForm = ({ accounts, onSave }: AccountsFormProps) => {
  const id = useId();
  // Undefined until the person types, so that a change from elsewhere still shows.
  const [typed, setTyped] = useState<string>();
  const text = typed ?? accounts.join("\n");

  return (
    <div className="field">
      <label htmlFor={id}>
        Google accounts to use, one per line, in order. Empty allows every signed-in account.
      </label>
      <textarea
        id={id}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        rows={3}
        value={text}
      />
      <Button
        disabled={typed === undefined}
        onClick={() => {
          onSave(text.split(/[\s,]+/).filter(Boolean));
          setTyped(undefined);
        }}
      >
        Save accounts
      </Button>
    </div>
  );
};
