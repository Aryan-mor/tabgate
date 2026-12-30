import { RELEASES_URL } from "@packages/control-api/address";
import type { Control } from "../api/use-control";
import { Button } from "../ui/button";

export const UpdateSetting = ({ control: { api, run, view } }: { control: Control }) => {
  const { available, canInstall, checkAutomatically, checkedAt, problem } = view.update;
  const checked = checkedAt
    ? `Last checked ${new Date(checkedAt * 1000).toLocaleString()}.`
    : "Not checked yet.";

  return (
    <div className="field">
      <label>
        <input
          checked={checkAutomatically}
          onChange={(event) => {
            const isOn = event.target.checked;
            run(() => api.setAutomaticUpdates(isOn));
          }}
          type="checkbox"
        />
        Look for a new version once a day
      </label>
      <p>{available ? `Version ${available} is there.` : checked}</p>
      {available && !canInstall ? (
        <a href={RELEASES_URL} rel="noreferrer" target="_blank">
          Download it
        </a>
      ) : null}
      {problem ? <p className="notice">{problem}</p> : null}
      <div className="row">
        <Button
          onClick={() => {
            run(api.checkForUpdates);
          }}
        >
          Check now
        </Button>
        {available && canInstall ? (
          <Button
            onClick={() => {
              run(api.install);
            }}
          >
            Install {available}
          </Button>
        ) : null}
      </div>
    </div>
  );
};
