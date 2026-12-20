// Data rule 3 (docs/SPEC.md): no deal terms or personal-finance information in the app, and money figures only in the typed number columns of the cost lists. Block currency figures in free text.
const CURRENCY = /(?:[$€£]\s?\d|\bUSD\s?\d|\d[\d,.]*\s?(?:k|m|mm|million|thousand|billion)?\s?(?:dollars|usd|euros)\b)/i;

export function dealDataProblem(text: string | undefined | null): string | null {
  if (!text) return null;
  if (CURRENCY.test(text))
    return 'This text contains a currency figure. Money figures go in the number fields of the cost lists, never in free text, and valuations and terms are not kept in this app. Please remove it and link the matching folder in SharePoint Documents.';
  return null;
}
