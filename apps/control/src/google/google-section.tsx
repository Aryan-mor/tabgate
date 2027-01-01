import type { Control } from "../api/use-control";
import { Button } from "../ui/button";
import { Section } from "../ui/section";
import { AccountsForm } from "./accounts-form";

const SITE_NAMES = { flow: "Flow", gemini: "Gemini" } as const;

/** Outside the component, so that the page scrolls once and not after each read. */
const scrollTo = (element: HTMLElement | null): void => {
  element?.scrollIntoView({ block: "center" });
};

interface GoogleSectionProps {
  control: Control;
  /** The site whose warning the page was opened for. */
  shownWarning: string | undefined;
}

export const GoogleSection = ({
  control: { api, run, view },
  shownWarning,
}: GoogleSectionProps) => (
  <Section title="Google">
    {view.warnings.map(({ id, message, site }) => (
      <div
        className={site === shownWarning ? "notice shown" : "notice"}
        key={id}
        ref={site === shownWarning ? scrollTo : undefined}
        role="alert"
      >
        <p>
          <strong>{SITE_NAMES[site]} warned:</strong> {message}
        </p>
        <p>Look at it in {SITE_NAMES[site]} in Chrome before you go on.</p>
        <Button
          onClick={() => {
            run(() => api.unlock(site, id));
          }}
        >
          Unlock {SITE_NAMES[site]}
        </Button>
      </div>
    ))}
    {view.warnings.length === 0 ? <p>No warning of Flow or Gemini.</p> : null}
    {view.accountsProblem ? <p className="notice">{view.accountsProblem}</p> : null}
    {view.usedUpAccounts.map(({ account, message, until }) => (
      <p className="notice" key={account}>
        <strong>{account}</strong> is left alone until {new Date(until * 1000).toLocaleString()}.{" "}
        {message}
      </p>
    ))}
    <AccountsForm
      accounts={view.accounts}
      onSave={(accounts) => {
        run(() => api.saveAccounts(accounts));
      }}
    />
  </Section>
);
