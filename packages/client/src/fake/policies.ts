import type { PolicyFacts } from "@nawah/contracts/policies"

/** The simulated server's owner (`?fake=1&policies`): everything filled in. */
export const examplePolicies: PolicyFacts = {
  operator: "Example Company",
  contact: "help@example.com",
  childSafety: "children@example.com",
  country: "SA",
  hostCountry: "DE",
  host: "Example Hosting",
  fileHost: "Example Files",
  emailService: "Example Mail",
  backupDays: 14,
  logDays: 7,
  authority: "Example Authority",
  liability: "SAR 100",
  effective: "2027-01-31",
  publisher: true,
  site: "https://chat.example",
  sessionDays: 30,
  keepDays: null,
  channels: true,
  stories: true,
  privacyUrl: null,
  termsUrl: null,
}
