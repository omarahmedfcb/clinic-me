// Step 8 B (BRANCHES-DESIGN §9 B): every external account the clinic owns, in one place. Nothing else writes them.
// The signing secret handed over at connect or reissue lives in this state for one showing and is never fetched again.
import { useState } from "react";
import { BotCredentialCard } from "./BotCredentialCard.tsx";
import { SocialLinksCard } from "./SocialLinksCard.tsx";
import { WhatsAppCard } from "./WhatsAppCard.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function ExternalAccountsSection({ authFetch }: { authFetch: AuthFetch }) {
  const [connected, setConnected] = useState(false);
  const [signingSecret, setSigningSecret] = useState<string | null>(null);
  return (
    <div className="mt-4 grid gap-4" data-testid="external-accounts">
      <WhatsAppCard
        authFetch={authFetch}
        onLoaded={setConnected}
        onConnected={setSigningSecret}
        onDisconnected={() => setSigningSecret(null)}
      />
      <BotCredentialCard authFetch={authFetch} connected={connected} signingSecret={signingSecret} onSigningSecret={setSigningSecret} />
      <SocialLinksCard authFetch={authFetch} />
    </div>
  );
}
