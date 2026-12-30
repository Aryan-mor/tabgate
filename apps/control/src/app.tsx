import type { ControlApi } from "./api/control-api";
import { useControl } from "./api/use-control";
import { ChromeSection } from "./chrome/chrome-section";
import { GoogleSection } from "./google/google-section";
import { ProgramsSection } from "./programs/programs-section";
import { SettingsSection } from "./settings/settings-section";
import { StatusSection } from "./status/status-section";

const HOW_TO_OPEN = "Open tabgate from the Start menu or run `tabgate open`.";

interface DashboardProps {
  api: ControlApi;
  shownWarning: string | undefined;
}

const Dashboard = ({ api, shownWarning }: DashboardProps) => {
  const read = useControl(api);
  if (read.state !== "ready") {
    return <p>{read.state === "ended" ? HOW_TO_OPEN : "Loading…"}</p>;
  }
  const { control } = read;
  return (
    <>
      {control.problem ? (
        <p className="notice" role="alert">
          {control.problem}
        </p>
      ) : null}
      <ProgramsSection control={control} />
      <StatusSection control={control} />
      <ChromeSection control={control} />
      <GoogleSection control={control} shownWarning={shownWarning} />
      <SettingsSection control={control} />
    </>
  );
};

interface AppProps {
  api: ControlApi | undefined;
  shownWarning?: string | undefined;
}

export const App = ({ api, shownWarning }: AppProps) => (
  <main>
    <h1>tabgate</h1>
    {api ? <Dashboard api={api} shownWarning={shownWarning} /> : <p>{HOW_TO_OPEN}</p>}
  </main>
);
