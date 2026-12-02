/*
 * Emergency and crisis numbers by country (PLAN.md section 11).
 *
 * This table is safety-critical: ural reads these lines out to people who may
 * be in danger. Every number below was read on the page named beside it on
 * 2026-12-01. Before adding or changing an entry, check it on the country's
 * own government or emergency-service site (or the organisation's own site
 * for a crisis line), note the source here, and update the date. A country
 * that has not been checked stays out of the table and gets the general line.
 *
 * Entries marked "second-hand" rest on UK government travel advice
 * (gov.uk/foreign-travel-advice/<country>/getting-help) plus a search snippet
 * of the national page, because the national site could not be opened
 * directly. Re-check those from a normal browser before relying on them.
 *
 * Crisis lines are written the way they are dialled inside the country. Most
 * are short codes that do not work from abroad.
 */

export type CountryLines = {
  /** What to dial in an emergency, ending with the country's name. */
  emergency: string;
  /** A crisis or suicide-prevention line, ending with the country's name. */
  crisis?: string;
};

/** PLAN.md section 9: the exact wording when the country is unknown. */
export const UNKNOWN_EMERGENCY_LINE =
  "your local emergency number (112 in Europe, 911 in the US and Canada)";

/** Keyed by ISO 3166-1 alpha-2 code, upper case. */
export const COUNTRY_LINES: Readonly<Record<string, CountryLines>> = {
  /*
   * European Union: 112 works in all 27 member states, free, from any phone.
   * Source: europa.eu/youreurope/citizens/travel/security-and-emergencies/emergency/index_en.htm
   * Also read directly: politi.dk/en/contact-the-police (DK), 112.ie (IE).
   * Crisis lines: the organisation's own site, named on each entry.
   */
  // telefonseelsorge.at
  AT: { emergency: "112 (Austria)", crisis: "Telefonseelsorge: 142 (Austria)" },
  // zelfmoord1813.be and preventionsuicide.be/la-ligne-decoute-0800-32-123
  BE: {
    emergency: "112 (Belgium)",
    crisis:
      "Zelfmoordlijn 1813: 1813 (Dutch) or Centre de Prévention du Suicide: 0800 32 123 (French) (Belgium)",
  },
  BG: { emergency: "112 (Bulgaria)" },
  HR: { emergency: "112 (Croatia)" },
  CY: { emergency: "112 (Cyprus)" },
  CZ: { emergency: "112 (Czechia)" },
  // livslinien.dk. Not open around the clock, so the hours are part of the line.
  DK: {
    emergency: "112 (Denmark)",
    crisis: "Livslinien: 70 201 201, every day 09:00-05:00 (Denmark)",
  },
  EE: { emergency: "112 (Estonia)" },
  // mieli.fi/tukea-ja-apua/kriisipuhelin
  FI: { emergency: "112 (Finland)", crisis: "MIELI Kriisipuhelin: 09 2525 0111 (Finland)" },
  // 3114.fr
  FR: {
    emergency: "112 (France)",
    crisis: "Numéro national de prévention du suicide: 3114 (France)",
  },
  // telefonseelsorge.de
  DE: {
    emergency: "112 (Germany)",
    crisis: "TelefonSeelsorge: 0800 1110111, 0800 1110222 or 116 123 (Germany)",
  },
  GR: { emergency: "112 (Greece)" },
  HU: { emergency: "112 (Hungary)" },
  // samaritans.org/how-we-can-help/contact-samaritan
  IE: { emergency: "112 or 999 (Ireland)", crisis: "Samaritans: 116 123 (Ireland)" },
  // telefonoamico.it
  IT: { emergency: "112 (Italy)", crisis: "Telefono Amico Italia: 02 2327 2327 (Italy)" },
  LV: { emergency: "112 (Latvia)" },
  LT: { emergency: "112 (Lithuania)" },
  LU: { emergency: "112 (Luxembourg)" },
  MT: { emergency: "112 (Malta)" },
  // 113.nl/heb-je-nu-hulp-nodig/hulplijn
  NL: { emergency: "112 (Netherlands)", crisis: "113 Zelfmoordpreventie: 113 (Netherlands)" },
  // 116sos.pl
  PL: { emergency: "112 (Poland)", crisis: "116sos.pl: 116 123 (Poland)" },
  PT: { emergency: "112 (Portugal)" },
  RO: { emergency: "112 (Romania)" },
  SK: { emergency: "112 (Slovakia)" },
  SI: { emergency: "112 (Slovenia)" },
  // sanidad.gob.es/linea024
  ES: {
    emergency: "112 (Spain)",
    crisis: "Línea 024 de atención a la conducta suicida: 024 (Spain)",
  },
  // 1177.se and krisinformation.se (helplines and support)
  SE: { emergency: "112 (Sweden)", crisis: "Självmordslinjen: 90101 (Sweden)" },

  /*
   * The rest of the EEA. Norway must never be shortened to "112": there 112
   * is the police, medical help is 113 and fire is 110.
   */
  // 112.is/en; crisis: raudikrossinn.is (Hjálparsíminn 1717)
  IS: { emergency: "112 (Iceland)", crisis: "Hjálparsími Rauða krossins: 1717 (Iceland)" },
  // dsb.no (nødmeldetjenesten), helsenorge.no, politiet.no; crisis: mentalhelse.no, kirkens-sos.no
  NO: {
    emergency: "113 ambulance, 110 fire, 112 police (Norway)",
    crisis: "Mental Helse Hjelpetelefonen: 116 123, or Kirkens SOS: 22 40 00 40 (Norway)",
  },
  // landespolizei.li; crisis: 143.ch (valid in Switzerland and Liechtenstein)
  LI: {
    emergency: "112, or 144 ambulance, 118 fire, 117 police (Liechtenstein)",
    crisis: "Die Dargebotene Hand: 143 (Liechtenstein)",
  },

  /* Europe outside the EU and EEA. */
  // ch.ch/en/safety-and-justice/emergencies-and-danger; crisis: 143.ch
  CH: {
    emergency: "112, or 144 ambulance, 118 fire, 117 police (Switzerland)",
    crisis: "Die Dargebotene Hand: 143 (Switzerland)",
  },
  // gov.uk/guidance/999-and-112-the-uks-national-emergency-numbers; crisis: samaritans.org
  GB: {
    emergency: "999 or 112 (United Kingdom)",
    crisis: "Samaritans: 116 123 (United Kingdom)",
  },
  // icisleri.gov.tr/acil-hizmet-veren-kurumlar-112-catisi-altinda-toplaniyor
  TR: { emergency: "112 (Türkiye)" },
  // mvs.gov.ua/en/news/112
  UA: { emergency: "112, or 103 ambulance, 101 fire, 102 police (Ukraine)" },
  // 112.md
  MD: { emergency: "112 (Moldova)" },
  // ame.rks-gov.net. "XK" is not an ISO code, but it is what geo-IP headers send for Kosovo.
  XK: { emergency: "112 (Kosovo)" },

  /* The Americas. */
  // 911.gov/calling-911; crisis: 988lifeline.org
  US: {
    emergency: "911 (United States)",
    crisis: "988 Suicide & Crisis Lifeline: call or text 988 (United States)",
  },
  // canada.ca (mental health: get help); crisis: 988.ca
  CA: {
    emergency: "911 (Canada)",
    crisis: "9-8-8 Suicide Crisis Helpline: call or text 988 (Canada)",
  },
  // gob.mx/911
  MX: { emergency: "911 (Mexico)" },
  // gov.br/anatel (serviços de utilidade pública e de emergência); crisis: cvv.org.br
  BR: { emergency: "190 police, 192 ambulance, 193 fire (Brazil)", crisis: "CVV: 188 (Brazil)" },
  // argentina.gob.ar/tema/emergencias
  AR: {
    emergency: "911 police or ambulance, 107 medical emergencies, 100 fire (Argentina)",
  },

  /* Asia and the Pacific. */
  // infrastructure.gov.au/media-communications/phone/triple-zero; crisis: lifeline.org.au
  AU: { emergency: "000 (Australia)", crisis: "Lifeline: 13 11 14 (Australia)" },
  // police.govt.nz/contact-us/111-police-emergency; crisis: 1737.org.nz
  NZ: { emergency: "111 (New Zealand)", crisis: "1737: call or text 1737 (New Zealand)" },
  // jnto.go.jp/emergency/eng/mi_guide.html; crisis: mhlw.go.jp/mamorouyokokoro/soudan/tel
  JP: {
    emergency: "110 police, 119 fire and ambulance (Japan)",
    crisis: "よりそいホットライン (Yorisoi Hotline): 0120-279-338 (Japan)",
  },
  // Second-hand: mois.go.kr and UK travel advice; crisis: 129.go.kr/109
  KR: {
    emergency: "112 police, 119 fire and ambulance (South Korea)",
    crisis: "자살예방상담전화 (suicide prevention line): 109 (South Korea)",
  },
  // nia.gov.cn/2022en/files/basic-html/page47.html
  CN: { emergency: "110 police, 120 ambulance, 119 fire (China)" },
  // Second-hand: UK travel advice and 112.gov.in; crisis: dghs.mohfw.gov.in (Tele MANAS)
  IN: { emergency: "112 (India)", crisis: "Tele MANAS: 14416 or 1800-89-14416 (India)" },
  // police.gov.sg/Contact-Us and scdf.gov.sg/home/contact-us
  SG: { emergency: "999 police, 995 ambulance and fire (Singapore)" },
  // malaysia.gov.my/en/topics/mers-999-emergency-line
  MY: { emergency: "999 (Malaysia)" },
  // indonesia.travel/us/en/general-information/staying-safe-in-indonesia
  ID: { emergency: "110 police, 118 or 119 ambulance, 113 fire (Indonesia)" },
  // Second-hand: ncr.dilg.gov.ph (unified 911) and UK travel advice
  PH: { emergency: "911 (Philippines)" },
  // thailand.prd.go.th (191 and 1669); the fire number 199 is second-hand (UK travel advice)
  TH: { emergency: "191 police, 1669 ambulance, 199 fire (Thailand)" },
  // Second-hand: UK travel advice. Vietnam plans to merge these into 113 in 2027: re-check then.
  VN: { emergency: "113 police, 114 fire, 115 ambulance (Vietnam)" },
  // Second-hand: UK travel advice and 999.gov.bd
  BD: { emergency: "999 (Bangladesh)" },

  /* The Middle East and Africa. */
  // u.ae/en/information-and-services/justice-safety-and-the-law/Safety/handling-emergencies
  AE: { emergency: "999 police, 998 ambulance, 997 fire (United Arab Emirates)" },
  // Second-hand: UK travel advice and my.gov.sa
  SA: { emergency: "911, or 999 police, 997 ambulance, 998 civil defence (Saudi Arabia)" },
  // gov.il (emergency information for tourists in Israel, PDF)
  IL: { emergency: "100 police, 101 ambulance, 102 fire (Israel)" },
  // westerncape.gov.za/know-who-you-can-call-emergency
  ZA: { emergency: "10111 police, 10177 ambulance, or 112 from a mobile phone (South Africa)" },
  // ncc.gov.ng (112 national emergency number)
  NG: { emergency: "112 (Nigeria)" },
  // nationalpolice.go.ke (NPS service standards)
  KE: { emergency: "999, 112 or 911 (Kenya)" },
};

/**
 * A country code in the table's form: two letters, upper case. Null for
 * anything else, so a missing or malformed header simply means "unknown".
 */
export function countryCode(country: string | null): string | null {
  const code = country?.trim() ?? "";
  return /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null;
}

function linesFor(country: string | null): CountryLines | undefined {
  const code = countryCode(country);
  return code ? COUNTRY_LINES[code] : undefined;
}

/** What to dial in an emergency, e.g. "112 (Denmark)". Falls back to the general line. */
export function emergencyLine(country: string | null): string {
  return linesFor(country)?.emergency ?? UNKNOWN_EMERGENCY_LINE;
}

/**
 * The crisis line to share, e.g. "Samaritans: 116 123 (United Kingdom)". Where
 * none has been verified for the country, the emergency line stands in.
 */
export function crisisLine(country: string | null): string {
  return linesFor(country)?.crisis ?? emergencyLine(country);
}
