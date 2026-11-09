// The webhook's log lines about a sender. Pure, so a test can hold them to masking: a phone number or Meta's user id is
// never written whole, only its last four characters.
export function maskSender(id: string | undefined): string {
  if (!id) return "unknown";
  return id.length <= 4 ? "****" : `***${id.slice(-4)}`;
}

export function notAPhoneWarning(at: Date, from: string, userId: string | undefined): string {
  return (
    `${at.toISOString()} WhatsApp: sender id ${maskSender(from)} is not a phone number ` +
    `(username/BSUID sender, user_id ${userId === undefined ? "absent" : maskSender(userId)}); the pipeline below assumes a phone number`
  );
}
