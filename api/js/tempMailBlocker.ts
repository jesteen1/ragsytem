/**
 * Disposable / Temporary Email Blocker for Email OTP Verification.
 * Rejects temporary email providers so only legitimate work or personal emails can sign up.
 */

const BLOCKED_TEMP_DOMAINS = new Set<string>([
  "10minutemail.com",
  "10minutemail.net",
  "10minutemail.org",
  "20minutemail.com",
  "33mail.com",
  "anonbox.net",
  "burnermail.io",
  "crazymailing.com",
  "discard.email",
  "discardmail.com",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "eromail.com",
  "fakeinbox.com",
  "fakemail.net",
  "fakemailgenerator.com",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "incognitomail.com",
  "inboxbear.com",
  "jetable.org",
  "kasmail.com",
  "mailcatch.com",
  "maildrop.cc",
  "mailexpire.com",
  "mailforspam.com",
  "mailinator.com",
  "mailinator.net",
  "mailinator.org",
  "mailnesia.com",
  "mailnull.com",
  "mailsac.com",
  "mailtemp.info",
  "meltmail.com",
  "mintemail.com",
  "mohmal.com",
  "moakt.com",
  "mytemp.email",
  "mytrashmail.com",
  "nada.email",
  "nowmymail.com",
  "owlymail.com",
  "pokemail.net",
  "sharklasers.com",
  "shitmail.me",
  "spam4.me",
  "spambox.us",
  "spamgourmet.com",
  "spammotel.com",
  "temp-mail.io",
  "temp-mail.org",
  "temp-mail.ru",
  "tempail.com",
  "tempinbox.com",
  "tempmail.co",
  "tempmail.com",
  "tempmail.de",
  "tempmail.io",
  "tempmail.net",
  "tempmail.org",
  "tempmail.plus",
  "tempmailaddress.com",
  "tempmailo.com",
  "tempomail.fr",
  "throwawaymail.com",
  "trash-mail.com",
  "trashmail.at",
  "trashmail.com",
  "trashmail.io",
  "trashmail.me",
  "trashmail.net",
  "trashmail.org",
  "wegwerfmail.de",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

const TEMP_DOMAIN_PATTERN =
  /(tempmail|temp-mail|trashmail|mailinator|guerrillamail|10minutemail|20minutemail|yopmail|throwaway|fakeinbox|fakemail|dispostable|burnermail|sharklasers|maildrop|getnada|mohmal|emailondeck|spamgourmet|mailnesia)/i;

export interface EmailValidationResult {
  valid: boolean;
  normalizedEmail: string;
  domain: string;
  reason?: string;
}

export function validateBusinessOrPersonalEmail(rawEmail: string): EmailValidationResult {
  const normalizedEmail = (rawEmail || "").trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  if (!emailRegex.test(normalizedEmail)) {
    return {
      valid: false,
      normalizedEmail,
      domain: "",
      reason: "Please enter a valid email address.",
    };
  }

  const domain = normalizedEmail.split("@")[1] || "";

  if (BLOCKED_TEMP_DOMAINS.has(domain) || TEMP_DOMAIN_PATTERN.test(domain)) {
    return {
      valid: false,
      normalizedEmail,
      domain,
      reason: `Temporary or disposable email provider '${domain}' is blocked. Please use a valid company or personal email address.`,
    };
  }

  const parts = domain.split(".");
  if (parts.length > 2) {
    const rootDomain = parts.slice(-2).join(".");
    if (BLOCKED_TEMP_DOMAINS.has(rootDomain) || TEMP_DOMAIN_PATTERN.test(rootDomain)) {
      return {
        valid: false,
        normalizedEmail,
        domain,
        reason: `Temporary or disposable email provider '${rootDomain}' is blocked. Please use a valid company or personal email address.`,
      };
    }
  }

  return {
    valid: true,
    normalizedEmail,
    domain,
  };
}
