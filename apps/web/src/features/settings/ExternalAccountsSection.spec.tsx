// Step 8 B on the clinic admin's screen: connecting waits for the operator's switch; a connected clinic sees its secrets as set,
// the signing secret once after reissue; disconnect asks first; revoke only when nothing depends on it; links clear with null.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocaleProvider } from "../../i18n/locale-context.tsx";
import { t } from "../../i18n/strings.ts";
import { ExternalAccountsSection } from "./ExternalAccountsSection.tsx";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const CONNECTION = { status: "ACTIVE", numberMode: "NEW_NUMBER", displayPhoneNumber: "+20 100 000 0001", disconnectReason: null };
const CREDENTIAL = { credentialId: "c1", issuedAt: "2026-11-01T10:00:00Z", issuedByName: "Admin", lastUsedAt: null, revokedAt: null, webhookUrl: null };

function renderSection(answers: { enabled: boolean; connection: unknown; credential: unknown }) {
  const authFetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/whatsapp/connection") return json({ enabled: answers.enabled, connection: answers.connection });
    if (path === "/api/clinic/bot-credential") return json({ credential: answers.credential });
    if (path === "/api/clinic/bot-credential/reissue") return json({ reissued: true, webhookSecret: "whsec-shown-once" });
    if (path === "/api/whatsapp/connection/disconnect") return json({ disconnected: true });
    if (path === "/api/clinic/social-links" && init?.method === "PUT") return json(JSON.parse(init.body as string));
    if (path === "/api/clinic/social-links") return json({ facebookUrl: "https://facebook.com/clinic", instagramUrl: null, googleUrl: null });
    return json({});
  });
  render(<LocaleProvider><ExternalAccountsSection authFetch={authFetch} /></LocaleProvider>);
  return authFetch;
}
const posted = (authFetch: ReturnType<typeof vi.fn>, path: string) => authFetch.mock.calls.filter(([p, i]) => p === path && (i as RequestInit | undefined)?.method !== undefined);

afterEach(cleanup);

describe("the clinic's external accounts", () => {
  test("before the operator enables WhatsApp there is nothing to connect, and the credential waits for the connection", async () => {
    renderSection({ enabled: false, connection: null, credential: null });
    expect((await screen.findByTestId("whatsapp-not-enabled")).textContent).toBe(t("settings.whatsapp.notEnabled"));
    expect(screen.queryByTestId("whatsapp-connect")).toBeNull();
    expect(await screen.findByTestId("bot-none")).toBeTruthy();
    expect(screen.queryByTestId("bot-reissue")).toBeNull();
  });

  test("enabled, the admin chooses the kind of number before Meta's window can open", async () => {
    renderSection({ enabled: true, connection: null, credential: null });
    expect((await screen.findByTestId<HTMLButtonElement>("whatsapp-connect")).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("number-type-new"));
    expect(screen.getByTestId<HTMLButtonElement>("whatsapp-connect").disabled).toBe(false);
  });

  test("connected, the token and the secret show as set; reissue shows the signing secret once, and revoke is not offered", async () => {
    const authFetch = renderSection({ enabled: true, connection: CONNECTION, credential: CREDENTIAL });
    expect((await screen.findByTestId("whatsapp-token-set")).textContent).toBe(t("settings.secretSet"));
    expect(screen.queryByTestId("signing-secret")).toBeNull();
    fireEvent.click(await screen.findByTestId("bot-reissue"));
    expect((await screen.findByTestId("signing-secret-value")).textContent).toBe("whsec-shown-once");
    expect(screen.getByTestId("signing-secret").textContent).toContain(t("bot.shownOnce"));
    expect(posted(authFetch, "/api/clinic/bot-credential/reissue")).toHaveLength(1);
    expect(screen.queryByTestId("bot-revoke")).toBeNull();
  });

  test("the clinic disconnects only after confirming what it ends", async () => {
    const authFetch = renderSection({ enabled: true, connection: CONNECTION, credential: CREDENTIAL });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(await screen.findByTestId("whatsapp-disconnect"));
    expect(posted(authFetch, "/api/whatsapp/connection/disconnect")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("whatsapp-disconnect"));
    await waitFor(() => expect(posted(authFetch, "/api/whatsapp/connection/disconnect")).toHaveLength(1));
    expect(confirm).toHaveBeenCalledWith(t("settings.whatsapp.disconnectConfirm"));
    confirm.mockRestore();
  });

  test("an emptied link is sent as null, which clears it", async () => {
    const authFetch = renderSection({ enabled: false, connection: null, credential: null });
    const facebook = await screen.findByTestId<HTMLInputElement>("social-facebookUrl");
    await waitFor(() => expect(facebook.value).toBe("https://facebook.com/clinic"));
    fireEvent.change(facebook, { target: { value: "" } });
    fireEvent.change(screen.getByTestId("social-instagramUrl"), { target: { value: "https://instagram.com/clinic" } });
    fireEvent.click(screen.getByTestId("save-social"));
    await waitFor(() => expect(posted(authFetch, "/api/clinic/social-links")).toHaveLength(1));
    const [, init] = posted(authFetch, "/api/clinic/social-links")[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ facebookUrl: null, instagramUrl: "https://instagram.com/clinic", googleUrl: null });
  });
});
