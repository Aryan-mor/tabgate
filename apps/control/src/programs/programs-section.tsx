import type { Control } from "../api/use-control";
import { Button } from "../ui/button";
import { Section } from "../ui/section";
import { ConnectRequest } from "./connect-request";

export const ProgramsSection = ({ control: { api, run, view } }: { control: Control }) => {
  const { apps, request } = view;
  return (
    <Section title="Programs">
      {request ? (
        <ConnectRequest
          key={request.id}
          onAllow={() => {
            run(() => api.allow(request.code));
          }}
          onDeny={() => {
            run(() => api.deny(request.code));
          }}
          request={request}
        />
      ) : null}
      {apps.length === 0 ? <p>No program is connected.</p> : null}
      <ul className="list">
        {apps.map((app) => (
          <li key={app.id}>
            <div>
              <strong>{app.name}</strong>
              <small>Connected {new Date(app.createdAt * 1000).toLocaleDateString()}</small>
            </div>
            <Button
              onClick={() => {
                run(() => api.removeApp(app.id));
              }}
              tone="danger"
            >
              Disconnect
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
};
