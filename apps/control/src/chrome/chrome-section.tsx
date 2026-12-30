import { useState } from "react";
import type { Control } from "../api/use-control";
import { Button } from "../ui/button";
import { Section } from "../ui/section";

const STATES = {
  connected: "The extension is connected.",
  offline: "Paired. Waiting for Chrome.",
  unavailable: "The extension cannot connect.",
  unpaired: "The extension is not paired yet.",
} as const;

const Steps = ({ folder }: { folder: null | string }) => (
  <ol>
    <li>
      Open <code>chrome://extensions</code> in Chrome and turn on <strong>Developer mode</strong>.
    </li>
    <li>
      Choose <strong>Load unpacked</strong> and pick{" "}
      {folder ? <code>{folder}</code> : "the extension folder of tabgate"}.
    </li>
    <li>Press the button here and enter the code in the popup of the extension.</li>
  </ol>
);

export const ChromeSection = ({ control: { api, run, view } }: { control: Control }) => {
  const [code, setCode] = useState<string>();
  const { extensionFolder, state } = view.chrome;
  const isPaired = state === "connected" || state === "offline";

  return (
    <Section title="Chrome">
      <p aria-live="polite">{STATES[state]}</p>
      {view.update.isExtensionChanged ? (
        <div className="notice">
          <p>
            Reload tabgate in <code>chrome://extensions</code>.
          </p>
          <Button
            onClick={() => {
              run(api.dismissExtensionNotice);
            }}
          >
            Done
          </Button>
        </div>
      ) : null}
      {isPaired ? null : <Steps folder={extensionFolder} />}
      {code && !isPaired ? (
        <p>
          Pairing code: <strong className="code">{code}</strong> (works for 5 minutes)
        </p>
      ) : null}
      {isPaired ? (
        <Button
          onClick={() => {
            setCode(undefined);
            run(api.unpair);
          }}
          tone="danger"
        >
          Forget the extension
        </Button>
      ) : (
        <Button
          onClick={() => {
            run(async () => {
              setCode(await api.pair());
            });
          }}
        >
          Get a pairing code
        </Button>
      )}
    </Section>
  );
};
