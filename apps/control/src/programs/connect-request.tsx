import { useEffect, useState } from "react";
import type { ConnectRequestView } from "@packages/control-api/view";
import { Button } from "../ui/button";

/** So that a click that was meant for something else does not allow a program. */
export const ALLOW_DELAY_MS = 1000;

interface ConnectRequestProps {
  onAllow: () => void;
  onDeny: () => void;
  request: ConnectRequestView;
}

/** Give it the id of the request as its key, so that each one starts fresh. */
export const ConnectRequest = ({ onAllow, onDeny, request }: ConnectRequestProps) => {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsReady(true);
    }, ALLOW_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="request" role="alert">
      <p>
        A program that calls itself <strong>“{request.name}”</strong> wants to connect.
      </p>
      <p>
        Code <strong className="code">{request.code}</strong>
      </p>
      <p>Allow it only if you started this and the program shows the same code.</p>
      <div className="row">
        <Button onClick={onDeny}>Deny</Button>
        <Button disabled={!isReady} onClick={onAllow}>
          Allow
        </Button>
      </div>
    </div>
  );
};
