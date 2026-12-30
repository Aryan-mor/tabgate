import { useEffect, useState } from "react";
import type { AutostartState } from "@packages/control-api/requests";
import type { Control } from "../api/use-control";

export const AutostartSetting = ({ control: { api, run } }: { control: Control }) => {
  const [state, setState] = useState<AutostartState>();

  // Read once and not with the rest, because it asks Windows each time.
  useEffect(() => {
    run(async () => {
      setState(await api.readAutostart());
    });
  }, [api, run]);

  return (
    <label>
      <input
        checked={state === "on"}
        disabled={state === undefined || state === "unsupported"}
        onChange={(event) => {
          const isOn = event.target.checked;
          run(async () => {
            setState(await api.setAutostart(isOn));
          });
        }}
        type="checkbox"
      />
      Start tabgate when you sign in to Windows
    </label>
  );
};
