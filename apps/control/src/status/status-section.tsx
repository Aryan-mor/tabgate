import type { Control } from "../api/use-control";
import { Button } from "../ui/button";
import { Section } from "../ui/section";

export const StatusSection = ({ control: { api, run, view } }: { control: Control }) => (
  <Section title="Status">
    <p>
      tabgate {view.version} serves programs at <code>{view.apiUrl}</code>
    </p>
    <p aria-live="polite">
      {view.activity.running ?? "No request is running."}
      {view.activity.waiting > 0 ? ` (${view.activity.waiting} waiting)` : null}
    </p>
    <p>Learned clicks: {view.learnedRecipes}</p>
    <p>
      Videos of Flow in this run: {view.videos.used} of {view.videos.maxPerRun}
    </p>
    <Button
      disabled={view.activity.running === null}
      onClick={() => {
        run(api.stopRequest);
      }}
    >
      Stop the request
    </Button>
    {view.learnedRecipes > 0 ? (
      <Button
        onClick={() => {
          run(api.clearRecipes);
        }}
      >
        Clear learned clicks
      </Button>
    ) : null}
  </Section>
);
