import { useState } from "react";
import type { Control } from "../api/use-control";
import { Button } from "../ui/button";

/** The address and key for a program that cannot ask to connect. */
export const ManualSetup = ({ control: { api, run } }: { control: Control }) => {
  const [text, setText] = useState<string>();
  return (
    <div className="field">
      {text ? <pre>{text}</pre> : null}
      <div className="row">
        <Button
          onClick={() => {
            if (text) {
              setText(undefined);
              return;
            }
            run(async () => {
              setText(await api.readSetup());
            });
          }}
        >
          {text ? "Hide the key" : "Show address and key"}
        </Button>
        <Button
          onClick={() => {
            setText(undefined);
            run(api.newKey);
          }}
          tone="danger"
        >
          Make a new key
        </Button>
      </div>
    </div>
  );
};
