// Both the native UMP adapter and the public guide CMP use the same TCF rules.
interface GoogleChoices {
  consent: (purpose: number) => boolean;
  interest: (purpose: number) => boolean;
  vendorConsent: boolean;
  vendorInterest: boolean;
  restriction: (purpose: number) => number | undefined;
}

export function googleMode(choices: GoogleChoices, allowPersonalization: boolean) {
  const { consent, interest, vendorConsent, vendorInterest, restriction } = choices;
  const permitted = (id: number) => {
    const rule = restriction(id);
    return (rule === undefined || rule === 1) && consent(id) === true;
  };
  if (vendorConsent !== true || !permitted(1)) return "local";
  // Google defaults to legitimate interest for these flexible purposes.
  // A publisher may instead require consent. Never combine unlike bases.
  for (const id of [2, 7, 9, 10]) {
    const rule = restriction(id);
    if (rule === 1) {
      if (consent(id) !== true) return "local";
    } else if ((rule !== undefined && rule !== 2) ||
        vendorInterest !== true || interest(id) !== true) {
      return "local";
    }
  }
  return allowPersonalization && permitted(3) && permitted(4) ? "personalized" : "nonpersonalized";
}
