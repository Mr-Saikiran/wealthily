// India's major banks for the pickers in Wealth Ally, grouped the way RBI lists them.
// Short names are what people call them; "Other" lets anyone type a bank that is not here.
export const BANK_GROUPS = [
  ['Public sector banks', [
    'State Bank of India', 'Punjab National Bank', 'Bank of Baroda', 'Canara Bank', 'Union Bank of India', 'Bank of India',
    'Indian Bank', 'Central Bank of India', 'Indian Overseas Bank', 'UCO Bank', 'Bank of Maharashtra', 'Punjab & Sind Bank',
  ]],
  ['Private banks', [
    'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'IndusInd Bank', 'Yes Bank', 'IDFC FIRST Bank', 'IDBI Bank',
    'Federal Bank', 'RBL Bank', 'Bandhan Bank', 'South Indian Bank', 'Karur Vysya Bank', 'City Union Bank', 'Karnataka Bank',
    'Tamilnad Mercantile Bank', 'DCB Bank', 'CSB Bank', 'Jammu & Kashmir Bank', 'Dhanlaxmi Bank', 'Nainital Bank',
  ]],
  ['Small finance banks', [
    'AU Small Finance Bank', 'Equitas Small Finance Bank', 'Ujjivan Small Finance Bank', 'Jana Small Finance Bank',
    'Suryoday Small Finance Bank', 'ESAF Small Finance Bank', 'Utkarsh Small Finance Bank', 'Capital Small Finance Bank',
    'Unity Small Finance Bank', 'Shivalik Small Finance Bank', 'North East Small Finance Bank',
  ]],
  ['Payments banks & post office', ['India Post Payments Bank', 'India Post (Post Office Savings)', 'Airtel Payments Bank', 'Fino Payments Bank', 'Jio Payments Bank', 'NSDL Payments Bank']],
  ['Foreign banks', ['Standard Chartered', 'HSBC', 'DBS Bank India', 'Deutsche Bank', 'Citibank', 'Barclays', 'Bank of America']],
];

// Lenders that are not banks but often hold Indian loans.
export const NBFCS = [
  'Bajaj Finance', 'Tata Capital', 'HDFC Credila', 'Aditya Birla Capital', 'Mahindra Finance', 'Shriram Finance', 'Muthoot Finance',
  'Manappuram Finance', 'L&T Finance', 'Cholamandalam Finance', 'Piramal Finance', 'LIC Housing Finance', 'PNB Housing Finance',
  'Bajaj Housing Finance', 'Poonawalla Fincorp', 'Hero FinCorp', 'IIFL Finance', 'Home Credit', 'Fullerton (SMFG India Credit)',
  'Navi', 'KreditBee', 'MoneyView', 'Fibe', 'Avanse', 'InCred',
];

export const BANKS = BANK_GROUPS.flatMap(([, names]) => names);

const ALIASES = [
  [/\b(sbi|state bank)\b/i, 'State Bank of India'], [/\bpnb\b|punjab national/i, 'Punjab National Bank'], [/\bbob\b|bank of baroda/i, 'Bank of Baroda'],
  [/\bhdfc\b(?!.*(credila|housing))/i, 'HDFC Bank'], [/\bicici\b/i, 'ICICI Bank'], [/\baxis\b/i, 'Axis Bank'], [/\bkotak\b/i, 'Kotak Mahindra Bank'],
  [/\bidfc\b/i, 'IDFC FIRST Bank'], [/\bidbi\b/i, 'IDBI Bank'], [/\bindusind\b/i, 'IndusInd Bank'], [/\byes bank\b/i, 'Yes Bank'],
  [/\bfederal\b/i, 'Federal Bank'], [/\brbl\b/i, 'RBL Bank'], [/\bcanara\b/i, 'Canara Bank'], [/\bunion bank\b/i, 'Union Bank of India'],
  [/\bboi\b|bank of india\b/i, 'Bank of India'], [/\bindian bank\b/i, 'Indian Bank'], [/\biob\b|indian overseas/i, 'Indian Overseas Bank'],
  [/\buco\b/i, 'UCO Bank'], [/\bau small|\bau bank/i, 'AU Small Finance Bank'], [/\bippb\b|india post payments/i, 'India Post Payments Bank'],
  [/\bpost office\b|india post\b/i, 'India Post (Post Office Savings)'], [/standard chartered|\bscb\b/i, 'Standard Chartered'], [/\bhsbc\b/i, 'HSBC'],
  [/\bdbs\b/i, 'DBS Bank India'], [/\bbandhan\b/i, 'Bandhan Bank'], [/\bcitib/i, 'Citibank'], [/\bairtel\b/i, 'Airtel Payments Bank'],
];

/** The listed bank a free-text name refers to ("HDFC", "sbi savings" → its full name), or '' if none. */
export function matchBank(text = '') {
  const t = String(text).trim();
  if (!t) return '';
  const exact = BANKS.find((b) => b.toLowerCase() === t.toLowerCase());
  if (exact) return exact;
  for (const [re, name] of ALIASES) if (re.test(t)) return name;
  return BANKS.find((b) => t.toLowerCase().includes(b.toLowerCase())) || '';
}

/** Short form for names and lists: "HDFC Bank" → "HDFC Bank", "State Bank of India" → "SBI". */
export function shortBank(name = '') {
  return ({ 'State Bank of India': 'SBI', 'Punjab National Bank': 'PNB', 'Kotak Mahindra Bank': 'Kotak', 'India Post (Post Office Savings)': 'Post Office' })[name] || name;
}
