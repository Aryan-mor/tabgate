import type { Control } from "../api/use-control";
import { Button } from "../ui/button";
import { Section } from "../ui/section";
import { AutostartSetting } from "./autostart-setting";
import { ManualSetup } from "./manual-setup";
import { UpdateSetting } from "./update-setting";

export const SettingsSection = ({ control }: { control: Control }) => (
  <Section title="Settings">
    <AutostartSetting control={control} />
    <UpdateSetting control={control} />
    <ManualSetup control={control} />
    <Button
      onClick={() => {
        control.run(control.api.shutdown);
      }}
      tone="danger"
    >
      Close tabgate
    </Button>
  </Section>
);
