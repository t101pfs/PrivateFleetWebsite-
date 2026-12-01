import { Document, Page, Text, View, Image, Font, StyleSheet, pdf } from '@react-pdf/renderer';
import logoFull from '@/assets/pf-logo-burgundy.png';
import cairoRegular from '@/assets/fonts/Cairo-Regular.ttf';
import cairoBold from '@/assets/fonts/Cairo-Bold.ttf';

Font.register({
  family: 'CairoArabic',
  fonts: [
    { src: cairoRegular, fontWeight: 'normal' },
    { src: cairoBold, fontWeight: 'bold' },
  ],
});

const enHonorific = (h?: 'mr' | 'mrs') => (h === 'mrs' ? 'Mrs.' : 'Mr.');
const arHonorific = (h?: 'mr' | 'mrs') => (h === 'mrs' ? 'السيدة' : 'السيد');

// Second-party/representative titles are free text (e.g. "HRH Prince", "Dr.",
// "Royal") instead of a fixed Mr./Mrs. toggle - a VIP/royal client's contract
// needs whatever title is actually correct, not just one of two options.
// Falls back to "Mr." if left blank.
const freeHonorific = (h?: string) => (h?.trim() ? h.trim() : 'Mr.');

const COLORS = {
  text: '#1A1A1A',
  muted: '#4A4A4A',
  border: '#333333',
  borderLight: '#999999',
  rowShade: '#EEEEEE',
  white: '#FFFFFF',
};

export interface ClientContractLeg {
  date: string;
  from: string;
  to: string;
  departureTime: string;
  passengers: number;
  duration?: string;
}

export interface ClientContractData {
  contractNumber: string;
  contractDateLabel: string;
  contractEndDate: string;
  /** 'individual' (default): secondPartyName is a person, secondPartyId is
   * their ID number (national ID or passport). 'entity': secondPartyName is
   * the company name, secondPartyRepresentative is required - secondPartyCrNumber
   * usually is too, but is left blank for entities with no CR (e.g. a government
   * ministry), which drops the "CR. No. (...)" clause entirely rather than
   * printing it empty. */
  partyType?: 'individual' | 'entity';
  secondPartyName: string;
  secondPartyCity?: string;
  /** Free text, in whichever language the contract itself is in - no
   * country list to keep in sync in two languages, same as every other
   * second-party field here (city, representative name, etc). Falls back
   * to Saudi Arabia only if left blank, not hardcoded unconditionally. */
  secondPartyCountry?: string;
  secondPartyId?: string;
  /** Which kind of ID secondPartyId holds. Defaults to 'national_id'. */
  secondPartyIdType?: 'national_id' | 'passport';
  secondPartyCrNumber?: string;
  secondPartyRepresentative?: string;
  aircraftType: string;
  paxCapacity: number | string;
  legs: ClientContractLeg[];
  mainPaxName: string;
  /** Base price before VAT - still the total when vatAmount isn't set
   * (non-domestic flights, which don't carry Saudi VAT). */
  grossPrice: number;
  /** Set only for domestic (Saudi) flights - printed as "base + VAT (VAT) =
   * total" instead of a single figure. */
  vatAmount?: number;
  currency: string;
  signerName: string;
  signerTitle: string;
  /** Honorific for whoever's named where. signerHonorific (Private Fleet's
   * own signer) defaults to 'mr'. The second party's titles are free text
   * so a VIP/royal client can get their actual title, not just Mr./Mrs. */
  signerHonorific?: 'mr' | 'mrs';
  secondPartyHonorific?: string;
  secondPartyRepHonorific?: string;
  /** When true, "Royal terminal" is listed as included in the gross charter
   * price instead of excluded from it. */
  royalTerminal?: boolean;
  /** Set on the priced option (SetOptionPricingDialog) - shown to Sales
   * there too, and printed here so the client sees it in writing. */
  pricingNote?: string;
  /** Who signs for the Second Party on the signature block - the main
   * passenger themselves, or someone signing on their behalf (an
   * assistant, company rep, etc). Defaults to 'representative', matching
   * the contract's original fixed wording. */
  secondPartySignerRole?: 'passenger' | 'representative';
}

const fmtMoney = (n: number, currency: string) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n) + ' ' + currency;

// Base price alone when there's no VAT; "base + VAT (VAT) = total" when
// there is, matching how domestic (Saudi) contracts already spell this out.
const priceLine = (grossPrice: number, vatAmount: number | undefined, currency: string) =>
  vatAmount
    ? `${fmtMoney(grossPrice, currency)} + ${fmtMoney(vatAmount, currency)} (VAT) = ${fmtMoney(grossPrice + vatAmount, currency)}`
    : fmtMoney(grossPrice, currency);

// ============================================================
// ENGLISH DOCUMENT
// ============================================================

const enStyles = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 50, paddingHorizontal: 44, fontFamily: 'Helvetica', fontSize: 10, color: COLORS.text, lineHeight: 1.3 },
  logoWrap: { alignItems: 'center', marginBottom: 14 },
  logoImg: { width: 108, height: 38, objectFit: 'contain' },

  title: { fontSize: 13, fontFamily: 'Helvetica-Bold', textAlign: 'center', textDecoration: 'underline', marginBottom: 10 },
  h2: { fontSize: 11, fontFamily: 'Helvetica-Bold', textDecoration: 'underline', marginTop: 8, marginBottom: 3 },
  p: { marginBottom: 5, textAlign: 'justify' },
  bold: { fontFamily: 'Helvetica-Bold' },
  item: { marginBottom: 2, flexDirection: 'row' },
  itemLabel: { width: 16 },
  itemBody: { flex: 1, textAlign: 'justify' },

  table: { border: `1 solid ${COLORS.border}`, marginTop: 3, marginBottom: 5 },
  tRow: { flexDirection: 'row', borderTop: `0.5 solid ${COLORS.border}` },
  tRowFirst: { flexDirection: 'row', backgroundColor: COLORS.rowShade },
  tCell: { flex: 1, fontSize: 8.5, padding: 4, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  tCellLast: { flex: 1, fontSize: 8.5, padding: 4, textAlign: 'center' },
  tHead: { flex: 1, fontSize: 8.5, fontFamily: 'Helvetica-Bold', padding: 4, textAlign: 'center', borderRight: `0.5 solid ${COLORS.border}` },
  tHeadLast: { flex: 1, fontSize: 8.5, fontFamily: 'Helvetica-Bold', padding: 4, textAlign: 'center' },

  sigRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20 },
  sigCol: { width: '45%' },
  sigHeading: { fontSize: 10, textDecoration: 'underline', marginBottom: 8 },
  sigName: { fontFamily: 'Helvetica-Bold', marginBottom: 1 },
  sigTitle: { fontFamily: 'Helvetica-Bold', marginBottom: 10 },
  sigLine: { marginBottom: 8 },

  pageNum: { position: 'absolute', bottom: 12, left: 0, right: 0, textAlign: 'center', fontSize: 9, color: COLORS.muted },
  // A lightweight signing strip repeated on every physical page (not just
  // the last one) - `fixed` makes react-pdf redraw this same View on each
  // page react-pdf splits the flowing content across, independent of where
  // that content happens to land.
  pageFooter: {
    position: 'absolute', bottom: 30, left: 44, right: 44,
    flexDirection: 'row', justifyContent: 'space-between',
  },
  pageFooterItem: { fontSize: 7.5, color: COLORS.muted },
  // Matches the page's own paddingBottom - normal-flow content (incl. the
  // full sigRow, which moves to a fresh page as a whole via wrap={false}
  // rather than ever being cut off mid-block) never renders below that
  // padding line, so this can't overlap real text on any page it lands on.
  pageFooterCover: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 50, backgroundColor: COLORS.white },
});

const EnLetterhead = () => (
  <View style={enStyles.logoWrap}>
    <Image src={logoFull} style={enStyles.logoImg} />
  </View>
);

const EnPageNum = () => (
  <Text style={enStyles.pageNum} render={({ pageNumber }) => `${pageNumber}`} fixed />
);

// `fixed` repeats this on every page react-pdf splits the content across.
// Hiding it on just the last page (which already has the full named
// signature block below) can't be done with a `render`-prop condition on
// `totalPages` - react-pdf resolves `fixed` nodes once during an early
// measurement pass where `totalPages` isn't known yet (always undefined),
// so a `pageNumber < totalPages` check resolves to false everywhere and the
// footer silently vanishes from every page, not just the last one (verified
// by rendering). EnPageFooterCover below covers it instead.
const EnPageFooter = () => (
  <View style={enStyles.pageFooter} fixed>
    <Text style={enStyles.pageFooterItem}>First Party Signature: _______________</Text>
    <Text style={enStyles.pageFooterItem}>Second Party Signature: _______________</Text>
  </View>
);

// A plain white block the same size as the footer's reserved space, placed
// as ordinary (non-fixed) flowing content right after the full signature
// block - so it only ever lands on the actual last page, whatever page
// number that turns out to be, and paints over EnPageFooter since it's
// declared after it.
const EnPageFooterCover = () => <View style={enStyles.pageFooterCover} />;

function EnItem({ letter, children }: { letter: string; children: React.ReactNode }) {
  return (
    <View style={enStyles.item}>
      <Text style={enStyles.itemLabel}>{letter}.</Text>
      <Text style={enStyles.itemBody}>{children}</Text>
    </View>
  );
}

function ClientContractDocumentEN({ data }: { data: ClientContractData }) {
  const legs = data.legs.length ? data.legs : [{ date: '', from: '', to: '', departureTime: '', passengers: 0 }];
  return (
    <Document>
      <Page size="A4" style={enStyles.page}>
        <EnLetterhead />
        <Text style={enStyles.title}>Charter flight Contract #{data.contractNumber}</Text>

        <Text style={enStyles.p}>
          On {data.contractDateLabel} an agreement was established by:
        </Text>
        <Text style={enStyles.p}>
          1. <Text style={enStyles.bold}>Private Fleet Services</Text> CR. No. (4030284062), Jeddah Al Murjan District, King
          Abdulaziz Rd, Phone No. 6512227, represented by {enHonorific(data.signerHonorific)} {data.signerName}{'\n'}
          Hereby referred to as (the "First Party")
        </Text>
        <Text style={enStyles.p}>And</Text>
        <Text style={enStyles.p}>
          {data.partyType === 'entity' ? (
            <>
              2. (Second Party Info: {data.secondPartyName}{data.secondPartyCrNumber ? `, CR. No. (${data.secondPartyCrNumber})` : ''}, {data.secondPartyCity || 'JEDDAH'}, {data.secondPartyCountry || 'KSA'}, represented by {freeHonorific(data.secondPartyRepHonorific)} {data.secondPartyRepresentative}){'\n'}
              Hereby referred to as (the "Second Party")
            </>
          ) : (
            <>
              2. (Second Party Info: {freeHonorific(data.secondPartyHonorific)} {data.secondPartyName}, {data.secondPartyCountry || 'KSA'}, {data.secondPartyCity || 'JEDDAH'}
              {data.secondPartyId ? `, ${data.secondPartyIdType === 'passport' ? 'Passport' : 'National ID'}#: ${data.secondPartyId}` : ''}){'\n'}
              Hereby referred to as (the "Second Party")
            </>
          )}
        </Text>

        <Text style={enStyles.h2}>Preamble</Text>
        <Text style={enStyles.p}>
          Where the First Party works within the field of aviation services and is capable to provide to the Second
          Party with the requested flights, upon the availability and ability of the operator. By such, Both Parties
          agree in their full competency and legal status to the terms and condition of this agreement as follows:
        </Text>

        <Text style={enStyles.h2}>Article (1):</Text>
        <Text style={enStyles.p}>
          The Preamble is an integral part of this contract, and is to be read and to be interpreted with it.
        </Text>

        <Text style={enStyles.h2}>Article (2): Subject of the Contract</Text>
        <Text style={enStyles.p}>
          Both Parties agree that the First Party is obliged to provide the Second Party proposed schedule: subject
          to schedule availability, over flight clearance/traffic rights and any other required authorizations
          and/or permits, for the performance of the flights to take place as the following:
        </Text>
        <Text style={{ marginBottom: 3 }}><Text style={enStyles.bold}>Aircraft type: </Text>{data.aircraftType}</Text>
        <Text style={{ marginBottom: 5 }}><Text style={enStyles.bold}>Passengers capacity: </Text>{data.paxCapacity}</Text>

        <View style={enStyles.table}>
          <View style={enStyles.tRowFirst}>
            <Text style={enStyles.tHead}>Date</Text>
            <Text style={[enStyles.tHead, { flex: 2 }]}>Route</Text>
            <Text style={enStyles.tHead}>DepTime</Text>
            <Text style={enStyles.tHead}>Pax number</Text>
            <Text style={enStyles.tHeadLast}>Flight Duration</Text>
          </View>
          {legs.map((leg, i) => (
            <View key={i} style={enStyles.tRow}>
              <Text style={enStyles.tCell}>{leg.date || '00/00/2026'}</Text>
              <Text style={[enStyles.tCell, { flex: 2 }]}>{leg.from && leg.to ? `${leg.from} - ${leg.to}` : ''}</Text>
              <Text style={enStyles.tCell}>{leg.departureTime || 'LT'}</Text>
              <Text style={enStyles.tCell}>{leg.passengers || ''}</Text>
              <Text style={enStyles.tCellLast}>{leg.duration || ''}</Text>
            </View>
          ))}
        </View>
        {data.pricingNote && (
          <Text style={[enStyles.p, { marginTop: 4 }]}>
            <Text style={enStyles.bold}>Note: </Text>{data.pricingNote}
          </Text>
        )}
        <Text style={enStyles.p}>The operating of the above schedule is subject to permits.</Text>

        <Text style={enStyles.h2}>Article (3): Duration of the Contract</Text>
        <Text style={enStyles.p}>
          Both Parties agree that the duration of this contract is measured by the duration of each flight, the
          contract comes to effect from the date of signatory and ends on ({data.contractEndDate}).
        </Text>

        <Text style={enStyles.h2}>Article (4): Main Pax Name: {data.mainPaxName}</Text>
        <Text style={enStyles.p}>
          Both Parties agree that the gross charter price is approved as (<Text style={enStyles.bold}>{priceLine(data.grossPrice, data.vatAmount, data.currency)}</Text>) which
          shall be paid directly after signing this agreement by the second party.{'\n'}
          Any additional charges will be incurred for payments received by Credit Card which will be determined and
          clarified on the Credit Card Confirmation Form.
        </Text>

        <Text style={[enStyles.p, enStyles.bold]}>The gross charter price mentioned above excludes prices of the following:</Text>
        <EnItem letter="a">Any changes to the above listed itinerary.</EnItem>
        <EnItem letter="b">Usage of internet, WIFI, or in-flight satellite telephone.</EnItem>
        <EnItem letter="c">Ground transportation for passenger.</EnItem>
        <EnItem letter="d">Royalties.</EnItem>
        <EnItem letter="e">Visas.</EnItem>
        <EnItem letter="f">Government fees{data.royalTerminal ? '' : ', Royal terminal'}.</EnItem>
        <EnItem letter="g">Charges customs or similar as charge to the Operator, fees for de-icing aircraft.</EnItem>

        <Text style={[enStyles.p, enStyles.bold, { marginTop: 6 }]}>The gross charter price mentioned above includes prices of the following:</Text>
        <EnItem letter="a">Use of aircraft.</EnItem>
        <EnItem letter="b">Fuel and oil.</EnItem>
        <EnItem letter="c">Handling landing permissions and flight fees.</EnItem>
        <EnItem letter="d">Overflight approvals.</EnItem>
        <EnItem letter="e">Flight planning fees.</EnItem>
        <EnItem letter="f">Crew expenses.</EnItem>
        <EnItem letter="g">Catering.</EnItem>
        {data.royalTerminal && <EnItem letter="h">Royal terminal.</EnItem>}

        <Text style={[enStyles.p, { marginTop: 6 }]}>
          All flights shall operate subject to the approval of the operator's Standard Terms and Conditions
          currently in force, provided by the first party.
        </Text>

        <Text style={enStyles.h2}>Article (5): Bank Account Details;</Text>
        <Text style={enStyles.p}>
          Transfer will be to the below bank account details:{'\n'}
          SNB Account Information:{'\n'}
          <Text style={enStyles.bold}>Bank Name: Saudi National Bank{'\n'}
          Name: Private Fleet Services{'\n'}
          Account: 13500000584200{'\n'}
          IBAN: SA1110000013500000584200{'\n'}</Text>
          Branch: Jeddah.
        </Text>

        <Text style={enStyles.h2}>Article (6): Documents</Text>
        <Text style={enStyles.p}>
          The Second Party is responsible for all passengers to carry the required documents (including but not
          limited to: passports, visas, health and other certificates) prior to the departure from the country of
          origin. If a passenger fails to provide the requisite travel documents, the First Party is not responsible
          and shall indemnify the Second Party for incurred losses and costs.
        </Text>

        <Text style={enStyles.h2}>Article (7): Cancellation / Change Fees</Text>
        <Text style={enStyles.p}>
          Both Parties agree that the applicable terms regarding cancellation (or the terms of the operator, if the
          fees are higher) shall be paid upon demand, calculated of the total charter price, as follows:
        </Text>
        <Text style={enStyles.p}>
          • 50% of the total price with immediate effect.{'\n'}
          • 75% of the total price for cancellations occurring less than 28 days prior to departure.{'\n'}
          • 100% of the total price for cancellations occurring less than 14 days prior to departure.{'\n'}
          • 100% of the total price for cancellations occurring less than 7 days prior to departure.
        </Text>

        <EnItem letter="a">
          Changes to the itinerary, as listed above, are not included in the mentioned prices as well as aircraft
          de-icing including on any positioning, de-positioning or ferry leg, any operator levied fuel surcharges,
          war risk insurance costs, any additional proceedings by the crew. Prices exclude any additional landings,
          re-routes, demurrage, or flight hours; as well as additional catering order, and the usage of the inflight
          telephone, internet access related charges, or ground transportation and royalties where applicable.
        </EnItem>
        <EnItem letter="b">Where any of the above costs are applicable, payments will be made by the Second Party upon receiving the invoice in respect to the related costs.</EnItem>
        <EnItem letter="c">All flights shall operate subject to the approval of the operator's Standard Terms and Conditions currently in force, provided by the first Party.</EnItem>
        <EnItem letter="d">The Second Party acknowledges that the aforesaid Flight is subject to all relevant authorities granting traffic rights and operational approvals, clearances and over flight permissions as required. This Flight is operated on charter for higher basis and subject to timely receipt of the requisite permissions.</EnItem>
        <EnItem letter="e">In case of cancellation by the Operator due to the above mentioned reasons, the Second Party will be compensated for the amount equal to the proportion of the unused hours (pro-rata) as applicable.</EnItem>
        <EnItem letter="f">In case of cancellation by the Operator due to AOG, the First Party will try his best to provide a replacement aircraft with the same price mentioned in this signed contract; in case the only available replacement aircraft has a higher cost, the second party has to pay the difference.</EnItem>
        <EnItem letter="g">The Second Party acknowledges that in the event the flight is postponed due to the actions of the Second Party or its representatives, the First Party has the right to consider the flight has been cancelled and to apply cancellation fees as per the above. The updated schedule will be considered as a new request subject to aircraft availability.</EnItem>
        <EnItem letter="h">The Second Party shall not hold the First Party responsible for the delay or cancellation of the flight due to Force Majeure, which might occur before or during the time of flight or transit.</EnItem>
        <EnItem letter="i">The Second Party acknowledges that the flight will be automatically cancelled if the Second Party or any of its members or representatives have infringed any of the regulations of the Kingdom of Saudi Arabia.</EnItem>

        <Text style={enStyles.h2}>Article (8): Liability</Text>
        <EnItem letter="a">The Second Party acknowledges and accepts that the First Party is not liable for the performance of the flight, and that the responsibility of the performance of the flights fall directly and solely on the operator of the flight.</EnItem>
        <EnItem letter="b">The Second Party will not hold the First Party accountable for any claim that shall be placed by the operator against the First Party which may result through any act or omission by the Second Party or that of its passengers.</EnItem>
        <EnItem letter="c">The Second Party acknowledges that in the event of Force Majeure, the First Party shall not be held responsible for the delay or cancellation of the flight due to Force Majeure, which might occur before or during the time of flight or transit.</EnItem>
        <EnItem letter="d">The First Party shall not be liable for any damages as a consequence of cancellation of the Flight due to insufficient approvals, clearances or any technical issues.</EnItem>
        <EnItem letter="e">The Second Party acknowledges that if they cause any damage in the aircraft, the First Party will evaluate the damage cost and the Second Party will settle all damage costs as per damage evaluation.</EnItem>
        <EnItem letter="f">The Second Party acknowledges that the First Party shall not be held liable for the actions of the Second Party, or its members or representatives.</EnItem>

        <Text style={enStyles.h2}>Article (9): Applicable Laws and Jurisdiction</Text>
        <EnItem letter="g">The Second Party acknowledges that this contract is governed by the laws and regulations of the Kingdom of Saudi Arabia.</EnItem>
        <EnItem letter="h">The Second Party acknowledge that the flight will be automatically cancelled if the representatives have infringed any of the Country's regulations.</EnItem>
        <EnItem letter="i">The First Party is not liable or responsible for our representatives' actions.</EnItem>
        <EnItem letter="j">The Second Party acknowledge that this contract is governed by the laws and regulations of the Kingdom of Saudi Arabia and International Aviation laws and regulations.</EnItem>
        <EnItem letter="k">The Second Party acknowledge that the flight will be automatically canceled if they or their representatives have infringed any of those regulations (such as smoking or getting pets on board without permission) the First Party is not liable for our representatives' actions.</EnItem>
        <EnItem letter="l">The Second Party acknowledges that in the event of dispute or difference arises in connection with the interpretation of performance of this contract, and where it cannot be resolved by way of friendly negotiation between the Parties, such disputes and differences shall be finally resolved through Arbitration. The Arbitration shall be performed by the "Saudi Center for Commercial Arbitration" in Jeddah, Saudi Arabia, where the official language of the arbitration shall be in Arabic. The arbitration cost shall be borne by the losing party.</EnItem>

        <Text style={enStyles.h2}>Article (10): Certification</Text>
        <Text style={enStyles.p}>
          The Second Party hereby certifies that it has read the foregoing Agreement, and that it has been
          thoroughly explained and that the Second Party fully understands the terms and conditions which
          constitute the entire contract. It is specifically agreed by both parties hereto that this contract shall
          be subject to modification only in writing and where it is approved and signed by both parties.
        </Text>

        <Text style={enStyles.h2}>Article (11): Contract Copies</Text>
        <Text style={enStyles.p}>
          This Contract is issued in two original copies, one for each of the parties to abide by.
        </Text>

        <View style={enStyles.sigRow} wrap={false}>
          <View style={enStyles.sigCol}>
            <Text style={enStyles.sigHeading}>The First Party</Text>
            <Text style={enStyles.sigName}>{enHonorific(data.signerHonorific)} {data.signerName}</Text>
            <Text style={enStyles.sigTitle}>{data.signerTitle}</Text>
            <Text style={enStyles.sigLine}>Signature: ___________________</Text>
            <Text style={enStyles.sigLine}>Date: ___________________</Text>
          </View>
          <View style={enStyles.sigCol}>
            <Text style={enStyles.sigHeading}>The Second Party</Text>
            <Text style={enStyles.sigName}>
              {data.secondPartySignerRole === 'passenger' ? 'Main Passenger:' : 'Passenger Representative:'}
            </Text>
            <Text style={enStyles.sigTitle}> </Text>
            <Text style={enStyles.sigLine}>Signature: ___________________</Text>
            <Text style={enStyles.sigLine}>Date: ___________________</Text>
          </View>
        </View>

        <EnPageFooter />
        {/* A direct child of Page, same as EnPageFooter/EnPageNum above -
            position:absolute resolves against its nearest parent, and
            nesting this inside sigRow or a wrapper earlier made it cover
            sigRow's own bottom lines instead of the page's bottom edge
            (verified by rendering). Declared last so it paints on top of
            EnPageFooter, and lands on the real last page simply because
            real content (sigRow, just above) always comes before it. */}
        <EnPageFooterCover />
        <EnPageNum />
      </Page>
    </Document>
  );
}

// ============================================================
// ARABIC DOCUMENT
// ============================================================

const arStyles = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 50, paddingHorizontal: 44, fontFamily: 'CairoArabic', fontSize: 10, color: COLORS.text, lineHeight: 1.4 },
  logoWrap: { alignItems: 'center', marginBottom: 14 },
  logoImg: { width: 108, height: 38, objectFit: 'contain' },

  companyName: { fontSize: 12, fontFamily: 'CairoArabic', fontWeight: 'bold', textAlign: 'center', marginBottom: 8 },
  // The contract number sits right beside its Arabic label (not spread
  // across the full page width) while still being its own isolated Text
  // node, so it stays put instead of landing wherever bidi reordering
  // happens to place it inside one mixed-script line.
  // alignItems:'center', not 'baseline' - the number (Helvetica) and the
  // label (CairoArabic) resolve to different baselines in their own fonts,
  // which 'baseline' aligned by, leaving a visible gap between them as if
  // they were on two separate lines (verified by rendering).
  titleRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6, marginBottom: 10 },
  // CairoArabic, not Helvetica-Bold - mixing fonts in one row left the
  // number sitting ~6pt above the label even with identical alignItems,
  // since the two fonts' baselines sit at different heights within their
  // own box (verified by rendering several alignItems values with no
  // effect, then confirming a shared font closes the gap to ~1pt).
  // CairoArabic renders Latin digits/letters fine, same as everywhere else
  // mixed values appear in this document.
  titleNumber: { fontSize: 12, fontFamily: 'CairoArabic', fontWeight: 'bold', textDecoration: 'underline' },
  title: { fontSize: 13, fontFamily: 'CairoArabic', fontWeight: 'bold', textDecoration: 'underline' },
  h2: { fontSize: 11, fontFamily: 'CairoArabic', fontWeight: 'bold', textDecoration: 'underline', marginTop: 8, marginBottom: 3, textAlign: 'right' },
  // "المادة (N):" as one Text mixed literal parens with Arabic words either
  // side of them - bidi mirrors "(" and ")" (swaps which glyph is used for
  // which) whenever they resolve to an RTL embedding level, which standard
  // Arabic text surrounding them triggers regardless of this style's own
  // direction setting, rendering "(6)" as ")6(" (verified by rendering,
  // with and without direction:'rtl' on this style - mirroring happened
  // either way). Isolating "(N):" into its own Text with no Arabic inside
  // it removes the adjacent strong-RTL character that was causing the
  // mirroring, same fix family as titleNumber/detailValue above.
  h2Parts: { flexDirection: 'row-reverse', gap: 4, marginTop: 8, marginBottom: 3 },
  h2PartText: { fontSize: 11, fontFamily: 'CairoArabic', fontWeight: 'bold', textDecoration: 'underline' },
  // Same isolated-value trick for a heading that ends in a Latin/mixed
  // value (e.g. a passenger's name) - the label pieces and the value are
  // each their own Text node, packed together at the right instead of one
  // Text node where the value could land anywhere.
  h2Row: { flexDirection: 'row-reverse', alignItems: 'center', gap: 4, marginTop: 8, marginBottom: 3 },
  // Same reasoning as titleNumber above - shared font with the label avoids
  // the baseline mismatch.
  h2RowValue: { fontSize: 11, fontFamily: 'CairoArabic', fontWeight: 'bold' },
  // direction:'rtl' below is the actual fix for the mixed Arabic/Latin
  // scrambling bug (a name after "السيد/", an embedded date, etc.) -
  // react-pdf's text engine defaults every paragraph's bidi base direction
  // to 'ltr' unless its OWN style says otherwise (confirmed by reading its
  // source - this property isn't inherited from a parent/Page style the
  // way fontFamily or textAlign are, so it has to be set directly on a
  // style whose Text node actually mixes Arabic with Latin/digit content).
  // Pure single-script text was never affected (bidi-js resolves it the
  // same either way), which is why most of the document looked fine
  // already, and why this is applied only to the two styles (`p` and
  // `itemBody`) that host paragraphs with an embedded Latin/digit value -
  // adding it more broadly (table cells, labels, the signature block)
  // was tried and made those specific runs vanish from the rendered PDF
  // entirely, so it's deliberately NOT applied there.
  p: { marginBottom: 5, textAlign: 'right', direction: 'rtl' },
  // A leading value (a percentage, a count) isolated from the sentence that
  // follows it, same reasoning as h2Row - reused for the cancellation-fee
  // percentages, each its own row instead of one Text block of four lines.
  pctItem: { flexDirection: 'row-reverse', marginBottom: 2 },
  pctLabel: { fontFamily: 'CairoArabic', fontWeight: 'bold', marginLeft: 4 },
  // Same fix as the contract number: a Latin/numeric value (beneficiary
  // name, account number, IBAN) embedded in a right-aligned Arabic line
  // lands wherever bidi reordering puts it, not at the left margin. Each
  // value gets its own isolated Text node instead. Packed together at the
  // right with flex-end+gap (same as titleRow/h2Row) so the value sits
  // beside its label instead of pinned all the way across the page.
  detailRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 6, marginBottom: 2 },
  detailLabel: { fontFamily: 'CairoArabic' },
  // CairoArabic, not Helvetica - same baseline-mismatch fix as titleNumber/
  // h2RowValue above; CairoArabic renders Latin digits/letters fine.
  detailValue: { fontFamily: 'CairoArabic' },
  bold: { fontWeight: 'bold' },
  item: { marginBottom: 2, flexDirection: 'row-reverse' },
  // A single "letter." Text relied on bidi to order the lone RTL letter and
  // the trailing neutral period - same category of bug as the lone "و"
  // fixed above, just a different short/isolated run - and rendered the
  // period before the letter instead of after it (verified by rendering).
  // Two explicit Text nodes in a plain row control the visual order
  // directly instead.
  itemLabel: { width: 16, flexDirection: 'row-reverse' },
  itemBody: { flex: 1, textAlign: 'right', direction: 'rtl' },

  table: { border: `1 solid ${COLORS.border}`, marginTop: 3, marginBottom: 5 },
  tRow: { flexDirection: 'row-reverse', borderTop: `0.5 solid ${COLORS.border}` },
  tRowFirst: { flexDirection: 'row-reverse', backgroundColor: COLORS.rowShade },
  tCell: { flex: 1, fontSize: 8.5, padding: 4, textAlign: 'center', borderLeft: `0.5 solid ${COLORS.border}` },
  tCellLast: { flex: 1, fontSize: 8.5, padding: 4, textAlign: 'center' },
  tHead: { flex: 1, fontSize: 8.5, fontFamily: 'CairoArabic', fontWeight: 'bold', padding: 4, textAlign: 'center', borderLeft: `0.5 solid ${COLORS.border}` },
  tHeadLast: { flex: 1, fontSize: 8.5, fontFamily: 'CairoArabic', fontWeight: 'bold', padding: 4, textAlign: 'center' },

  sigRow: { flexDirection: 'row-reverse', justifyContent: 'space-between', marginTop: 20 },
  sigCol: { width: '45%', alignItems: 'flex-end' },
  sigHeading: { fontSize: 10, textDecoration: 'underline', marginBottom: 8 },
  sigName: { fontFamily: 'CairoArabic', fontWeight: 'bold', marginBottom: 1, textAlign: 'right', direction: 'rtl', width: '100%' },
  sigTitle: { fontFamily: 'CairoArabic', fontWeight: 'bold', marginBottom: 10 },
  sigLine: { marginBottom: 8 },
  // Word, colon and blank as three isolated Text nodes, not two - even
  // "التوقيع:" alone (one word plus a trailing colon) let the colon's
  // neutral direction get resolved to the wrong side of the word. Splitting
  // the colon out into its own node and tucking it tight against the word
  // in its own non-gapped group (gap only before the blank) pins it in
  // place regardless of bidi resolution.
  sigLineRow: { flexDirection: 'row-reverse', alignItems: 'center', gap: 3, marginBottom: 8 },
  sigLineLabelGroup: { flexDirection: 'row-reverse' },
  sigLineLabel: { fontFamily: 'CairoArabic', fontSize: 10 },
  sigLineBlank: { fontSize: 10 },

  pageNum: { position: 'absolute', bottom: 12, left: 0, right: 0, textAlign: 'center', fontSize: 9, color: COLORS.muted },
  // Same per-page signing strip as the English document - see its comment.
  // Label and blank line are two isolated Text nodes (same trick as
  // detailRow/h2Row above), not one mixed Arabic+underscore string - a
  // single Text here resolves its bidi direction as LTR by default (same
  // rule noted by the `p`/`itemBody` comment above), which left the colon
  // and the blank line on the wrong side of the label.
  pageFooter: {
    position: 'absolute', bottom: 30, left: 44, right: 44,
    flexDirection: 'row-reverse', justifyContent: 'space-between',
  },
  pageFooterPair: { flexDirection: 'row-reverse', alignItems: 'center', gap: 3 },
  pageFooterLabel: { fontSize: 7.5, color: COLORS.muted, fontFamily: 'CairoArabic' },
  pageFooterLine: { fontSize: 7.5, color: COLORS.muted },
  pageFooterCover: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 50, backgroundColor: COLORS.white },
});

const ArLetterhead = () => (
  <View style={arStyles.logoWrap}>
    <Image src={logoFull} style={arStyles.logoImg} />
  </View>
);

const ArPageNum = () => (
  <Text style={arStyles.pageNum} render={({ pageNumber }) => `${pageNumber}`} fixed />
);

// See the English version's comment above - hidden on the last page via
// ArPageFooterCover instead of a totalPages render condition, which doesn't
// work for `fixed` nodes.
const ArPageFooter = () => (
  <View style={arStyles.pageFooter} fixed>
    <View style={arStyles.pageFooterPair}>
      <Text style={arStyles.pageFooterLabel}>توقيع الطرف الأول:</Text>
      <Text style={arStyles.pageFooterLine}>_______________</Text>
    </View>
    <View style={arStyles.pageFooterPair}>
      <Text style={arStyles.pageFooterLabel}>توقيع الطرف الثاني:</Text>
      <Text style={arStyles.pageFooterLine}>_______________</Text>
    </View>
  </View>
);

const ArPageFooterCover = () => <View style={arStyles.pageFooterCover} />;

function ArHeading({ num, title }: { num: string; title?: string }) {
  return (
    <View style={arStyles.h2Parts}>
      <Text style={arStyles.h2PartText}>المادة</Text>
      <Text style={arStyles.h2PartText}>{`(${num}):`}</Text>
      {title ? <Text style={arStyles.h2PartText}>{` ${title}`}</Text> : null}
    </View>
  );
}

function ArItem({ letter, children }: { letter: string; children: React.ReactNode }) {
  return (
    <View style={arStyles.item}>
      <View style={arStyles.itemLabel}>
        <Text>{letter}</Text>
        <Text>.</Text>
      </View>
      <Text style={arStyles.itemBody}>{children}</Text>
    </View>
  );
}

function ArPercentItem({ pct, children }: { pct: string; children: React.ReactNode }) {
  return (
    <View style={arStyles.pctItem}>
      <Text style={arStyles.pctLabel}>{pct}</Text>
      <Text style={arStyles.itemBody}>{children}</Text>
    </View>
  );
}

function ClientContractDocumentAR({ data }: { data: ClientContractData }) {
  const legs = data.legs.length ? data.legs : [{ date: '', from: '', to: '', departureTime: '', passengers: 0 }];
  return (
    <Document>
      <Page size="A4" style={arStyles.page}>
        <ArLetterhead />
        <Text style={arStyles.companyName}>شركة الأسطول الخاص للطيران</Text>
        <View style={arStyles.titleRow}>
          <Text style={arStyles.titleNumber}>{data.contractNumber}</Text>
          <Text style={arStyles.title}>عقد ايجار طائرة رقم</Text>
        </View>

        <Text style={arStyles.p}>أبرم هذا العقد بتاريخ {data.contractDateLabel} بين كل من:</Text>
        {/* No literal "(" / ")" inside any wrapping Arabic paragraph below -
            react-pdf mis-renders a mirrored parenthesis as a wrong, unrelated
            glyph whenever line-wrapping happens to place it at the edge of a
            line (verified by rendering: reproduces with real test data, the
            exact wrap point shifts with name/city length so it isn't
            reliably avoidable any other way). Commas stand in for parens
            throughout this document instead. */}
        <ArItem letter="1">
          شركة الأسطول الخاص للطيران، سجل تجاري رقم 4030284062، وعنوانها جدة، حي المرجان، طريق الملك عبد
          العزيز، هاتف رقم 6512227، ويمثلها {arHonorific(data.signerHonorific)}/ {data.signerName}، يشار إليها فيما يلي باسم "الطرف الأول"
        </ArItem>
        {/* "و" ("and") folded into the start of item 2's paragraph instead
            of sitting alone on its own line - a lone single character on
            its own short line rendered as a wrong, unrelated glyph here
            too (same family of bug as the mirrored-parenthesis issue
            above, different trigger; verified by rendering - the isolated
            "و" by itself showed up as "g" regardless of which style, with
            or without direction:'rtl', it used). */}
        <ArItem letter="2">
          {data.partyType === 'entity' ? (
            <>
              و معلومات الطرف الثاني: {data.secondPartyName}{data.secondPartyCrNumber ? `، سجل تجاري رقم ${data.secondPartyCrNumber}` : ''}، وعنوانها {data.secondPartyCity || 'جدة'}،
              {data.secondPartyCountry || 'المملكة العربية السعودية'}، ويمثلها {freeHonorific(data.secondPartyRepHonorific)}/ {data.secondPartyRepresentative}، يشار إليه فيما يلي باسم "الطرف الثاني"
            </>
          ) : (
            <>
              و معلومات الطرف الثاني: {freeHonorific(data.secondPartyHonorific)}/ {data.secondPartyName}، {data.secondPartyCountry || 'المملكة العربية السعودية'}، {data.secondPartyCity || 'جدة'}
              {data.secondPartyId ? `، ${data.secondPartyIdType === 'passport' ? 'رقم جواز السفر' : 'رقم الهوية'}: ${data.secondPartyId}` : '، رقم الهوية: ..........'}
              ، يشار إليه فيما يلي باسم "الطرف الثاني"
            </>
          )}
        </ArItem>

        <Text style={arStyles.h2}>التمهيد</Text>
        <Text style={arStyles.p}>
          حيث يعمل الطرف الأول في مجال خدمات الطيران وهو قادر على تزويد الطرف الثاني بالرحلات المطلوبة، بناءً على توافر
          وقدرة المشغل. وبموجب هذا العقد، اتفق الطرفان وهما بكفاءتهما الكاملة ووضعهما القانوني على الشروط والأحكام
          الخاصة بهذا العقد على النحو التالي:
        </Text>

        <ArHeading num="1" />
        <Text style={arStyles.p}>يعتبر التمهيد أعلاه جزءًا لا يتجزأ من هذا العقد، ويجب قراءتهما وتفسيرهما معًا.</Text>

        <ArHeading num="2" title="موضوع العقد" />
        <Text style={arStyles.p}>
          اتفق الطرفان على أن الطرف الأول ملزم بتقديم الجدول الزمني المقترح للطرف الثاني: وفقًا لتوافر الجدول الزمني،
          وتراخيص التحليق / حقوق المرور وأي تصاريح و/أو أذونات أخرى مطلوبة لأداء الرحلات الجوية على النحو التالي:
        </Text>
        <View style={arStyles.detailRow}>
          <Text style={arStyles.detailValue}>{data.aircraftType}</Text>
          <Text style={[arStyles.detailLabel, arStyles.bold]}>نوع الطائرة:</Text>
        </View>
        <View style={[arStyles.detailRow, { marginBottom: 5 }]}>
          <Text style={arStyles.detailValue}>{data.paxCapacity}</Text>
          <Text style={[arStyles.detailLabel, arStyles.bold]}>سعة الركاب:</Text>
        </View>

        <View style={arStyles.table}>
          <View style={arStyles.tRowFirst}>
            <Text style={arStyles.tHead}>التاريخ</Text>
            <Text style={[arStyles.tHead, { flex: 2 }]}>المسار</Text>
            <Text style={arStyles.tHead}>وقت المغادرة</Text>
            <Text style={arStyles.tHead}>عدد الركاب</Text>
            <Text style={arStyles.tHeadLast}>مدة الرحلة</Text>
          </View>
          {legs.map((leg, i) => (
            <View key={i} style={arStyles.tRow}>
              <Text style={arStyles.tCell}>{leg.date || '00/00/2026'}</Text>
              {/* "{from} - {to}" as one string gets reordered by Arabic's
                  right-to-left layout - correct to read, but at a glance
                  looks backwards on a document this important. Laying the
                  two airports out explicitly left-to-right with an arrow
                  (its own row, not row-reverse, so it can't be re-flipped by
                  the surrounding RTL table) makes the direction unambiguous
                  either way. flex: 2 (not 1, like the other columns) - two
                  full airport names plus the arrow need more room than a
                  date, time, pax count or duration ever do, or they cram
                  into each other at this column's width. */}
              <View style={[arStyles.tCell, { flex: 2, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }]}>
                {leg.from && leg.to ? (
                  <>
                    <Text style={{ fontSize: 8.5 }}>{leg.from}</Text>
                    <Text style={{ fontSize: 8.5 }}> {'->'} </Text>
                    <Text style={{ fontSize: 8.5 }}>{leg.to}</Text>
                  </>
                ) : null}
              </View>
              <Text style={arStyles.tCell}>{leg.departureTime || 'التوقيت المحلي'}</Text>
              <Text style={arStyles.tCell}>{leg.passengers || ''}</Text>
              <Text style={arStyles.tCellLast}>{leg.duration || ''}</Text>
            </View>
          ))}
        </View>
        {data.pricingNote && (
          <View style={{ marginTop: 4, marginBottom: 2 }}>
            <Text style={[arStyles.p, arStyles.bold]}>ملاحظة:</Text>
            {/* Isolated on its own line, not mixed into the same Arabic
                paragraph as the label - a Latin note value sharing a Text
                node (or even just a line) with Arabic content gets reordered
                by bidi resolution instead of staying put, the same class of
                bug fixed elsewhere in this file (contract number, signer
                name) by isolating the value into its own node. */}
            <Text style={[arStyles.p, { textAlign: 'left' }]}>{data.pricingNote}</Text>
          </View>
        )}
        <Text style={arStyles.p}>يخضع العمل بالجدول أعلاه للحصول على التصاريح.</Text>

        <ArHeading num="3" title="مدة العقد" />
        <Text style={arStyles.p}>
          اتفق الطرفان على قياس مدة هذا العقد بمدة كل رحلة، ويدخل العقد حيز التنفيذ من تاريخ التوقيع وينتهي في تاريخ
          {data.contractEndDate}.
        </Text>

        <View style={arStyles.h2Row}>
          <Text style={arStyles.h2PartText}>المادة</Text>
          <Text style={arStyles.h2PartText}>(4):</Text>
          <Text style={arStyles.h2PartText}>اسم الراكب الرئيسي:</Text>
          <Text style={arStyles.h2RowValue}>{data.mainPaxName}</Text>
        </View>
        <Text style={arStyles.p}>
          اتفق الطرفان على الموافقة على السعر الإجمالي للإيجار والبالغ <Text style={arStyles.bold}>{priceLine(data.grossPrice, data.vatAmount, data.currency)}</Text> والذي يلتزم
          الطرف الثاني بدفعه مباشرة بعد توقيع هذا العقد. سيتم تكبد أي رسوم إضافية للمدفوعات المستلمة عن طريق بطاقة
          الائتمان والتي سيتم تحديدها وتوضيحها في نموذج تأكيد بطاقة الائتمان.
        </Text>

        <Text style={[arStyles.p, arStyles.bold]}>لا يشمل السعر الإجمالي للإيجار المذكور أعلاه الأسعار التالية:</Text>
        <ArItem letter="ا">أي تغييرات في خط سير الرحلة المذكورة أعلاه.</ArItem>
        <ArItem letter="ب">استخدام الإنترنت أو الواي فاي أو الهاتف عبر الأقمار الصناعية على متن الطائرة.</ArItem>
        <ArItem letter="ت">النقل البري للركاب.</ArItem>
        <ArItem letter="ث">الإتاوات.</ArItem>
        <ArItem letter="ج">التأشيرات.</ArItem>
        <ArItem letter="ح">الرسوم الحكومية{data.royalTerminal ? '' : ' - الصالة الملكية'}.</ArItem>
        <ArItem letter="خ">الرسوم الجمركية أو ما شابه ذلك كرسوم على المشغل لإزالة الجليد عن الطائرات.</ArItem>

        <Text style={[arStyles.p, arStyles.bold, { marginTop: 6 }]}>يشمل السعر الإجمالي للإيجار المذكور أعلاه الأسعار التالية:</Text>
        <ArItem letter="ا">استخدام الطائرات.</ArItem>
        <ArItem letter="ب">الوقود والزيت.</ArItem>
        <ArItem letter="ت">معالجة أذونات الهبوط ورسوم الطيران.</ArItem>
        <ArItem letter="ث">موافقات التحليق.</ArItem>
        <ArItem letter="ج">رسوم تخطيط الرحلة.</ArItem>
        <ArItem letter="ح">نفقات الطاقم.</ArItem>
        <ArItem letter="خ">خدمات تقديم الطعام.</ArItem>
        {data.royalTerminal && <ArItem letter="د">الصالة الملكية.</ArItem>}

        <Text style={[arStyles.p, { marginTop: 6 }]}>
          يُسمح بجميع الرحلات الجوية حسب موافقة المشغل الخاصة بالشروط والأحكام القياسية السارية حاليًا والتي يقدمها
          الطرف الأول.
        </Text>

        {/* Was printed in the opposite order from the English version (which
            has Bank Account Details at Article 5, Documents at Article 6) -
            since both language copies are signed as equally-valid originals
            (Article 11), the same article number must mean the same clause
            in both. Swapped to match. */}
        <ArHeading num="5" title="تفاصيل الحساب البنكي" />
        <Text style={arStyles.p}>إسم البنك: البنك الأهلي السعودي</Text>
        <View style={arStyles.detailRow}>
          <Text style={arStyles.detailValue}>Private Fleet Services</Text>
          <Text style={arStyles.detailLabel}>إسم المستفيد:</Text>
        </View>
        <View style={arStyles.detailRow}>
          <Text style={arStyles.detailValue}>13500000584200</Text>
          <Text style={arStyles.detailLabel}>رقم الحساب:</Text>
        </View>
        <View style={arStyles.detailRow}>
          <Text style={arStyles.detailValue}>SA1110000013500000584200</Text>
          <Text style={arStyles.detailLabel}>رقم الآيبان:</Text>
        </View>

        <ArHeading num="6" title="المستندات" />
        <Text style={arStyles.p}>
          يتحمل الطرف الثاني المسؤولية عن حمل جميع الركاب المستندات المطلوبة، بما في ذلك على سبيل المثال لا الحصر:
          جوازات السفر والتأشيرات والشهادات الصحية وغيرها، قبل مغادرة بلدهم الأصلي. إذا أخفق الراكب في تقديم مستندات
          السفر المطلوبة، فلا يعتبر الطرف الأول مسؤولًا ويجب على الطرف الثاني التعويض عن الخسائر والتكاليف المتكبدة.
        </Text>

        <ArHeading num="7" title="رسوم الإلغاء / التغيير" />
        <Text style={arStyles.p}>
          يتفق الطرفان على دفع الشروط المطبقة فيما يتعلق بالإلغاء، أو شروط المشغل إذا كانت الرسوم أعلى، عند الطلب،
          محسوبة من السعر الإجمالي للإيجار، على النحو التالي:
        </Text>
        <ArPercentItem pct="50٪">من السعر الإجمالي عند الإلغاء الفوري.</ArPercentItem>
        <ArPercentItem pct="75٪">من السعر الإجمالي لعمليات الإلغاء التي تحدث قبل أقل من 28 يومًا من المغادرة.</ArPercentItem>
        <ArPercentItem pct="100٪">من السعر الإجمالي لعمليات الإلغاء التي تحدث قبل أقل من 14 يومًا من المغادرة.</ArPercentItem>
        <ArPercentItem pct="100٪">من السعر الإجمالي لعمليات الإلغاء التي تحدث قبل أقل من 7 أيام من المغادرة.</ArPercentItem>

        <ArItem letter="ا">
          لا تدرج التغييرات في خط سير الرحلة، على النحو المذكور أعلاه، في الأسعار المذكورة بالإضافة إلى إزالة الجليد
          عن الطائرات بما في ذلك أي خدمات تحديد للموقع أو عدم تحديد المواقع أو الرحلات الخالية، وأي رسوم إضافية
          للوقود يفرضها المشغل، وتكاليف التأمين ضد مخاطر الحرب، وأي إجراءات إضافية من قبل الطاقم. ولا تشمل الأسعار أي
          عمليات هبوط أو إعادة توجيه أو غرامات تأخير أو ساعات طيران إضافية؛ بالإضافة إلى خدمات طلب تقديم الطعام
          الإضافي، واستخدام الهاتف على متن الطائرة، والرسوم المتعلقة بالوصول إلى الإنترنت، أو النقل البري والإتاوات
          عند الاقتضاء.
        </ArItem>
        <ArItem letter="ب">في حالة تطبيق أي من التكاليف المذكورة أعلاه، يدفع الطرف الثاني الفاتورة عند استلامها والتي تتعلق بالتكاليف ذات الصلة.</ArItem>
        <ArItem letter="ت">يُسمح بجميع الرحلات الجوية حسب موافقة المشغل الخاصة بالشروط والأحكام القياسية السارية حاليًا والتي يقدمها الطرف الأول.</ArItem>
        <ArItem letter="ث">يقر الطرف الثاني بأن الرحلة المذكورة أعلاه تخضع لجميع السلطات ذات الصلة التي تمنح حقوق المرور والموافقات التشغيلية والموافقات وتصاريح الطيران على النحو المطلوب. يتم تشغيل هذه الرحلة على أساس الإيجار حسب الأعلى وتخضع لاستلام الأذونات المطلوبة في الوقت المناسب.</ArItem>
        <ArItem letter="ج">في حالة الإلغاء من قبل المشغل للأسباب المذكورة أعلاه، سيعوض الطرف الثاني عن المبلغ المساوي لنسبة الساعات غير المستخدمة، بالتناسب، حسب الاقتضاء.</ArItem>
        <ArItem letter="ح">في حالة الإلغاء من قبل المشغل بسبب إخفاق الطائرة في العمل، سيبذل الطرف الأول قصارى جهده لتوفير طائرة بديلة بنفس السعر المذكور في هذا العقد الموقّع؛ وفي حالة وجود تكلفة أعلى للطائرة البديلة المتاحة، يتعين على الطرف الثاني دفع الفرق.</ArItem>
        <ArItem letter="خ">يقر الطرف الثاني بأنه في حالة تأجيل الرحلة بسبب تصرفات الطرف الثاني أو ممثليه، يحق للطرف الأول اعتبار الرحلة قد تم إلغاؤها مع تطبيق رسوم الإلغاء على النحو المذكور أعلاه. ويعتبر الجدول الزمني المحدّث طلبًا جديدًا رهنًا بتوافر الطائرات.</ArItem>
        <ArItem letter="د">لا يجوز للطرف الثاني تحميل الطرف الأول المسؤولية عن تأخير أو إلغاء الرحلة بسبب أحداث القوة القاهرة، والتي قد تحدث قبل أو أثناء وقت الرحلة أو المرور.</ArItem>
        <ArItem letter="ذ">يقر الطرف الثاني بأن الرحلة ستُلغى تلقائيًا إذا انتهك الطرف الثاني أو أي من أعضائه أو ممثليه أيًا من أنظمة المملكة العربية السعودية.</ArItem>

        <ArHeading num="8" title="المسؤولية" />
        <ArItem letter="ا">يقر الطرف الثاني ويقبل عدم مسؤولية الطرف الأول عن أداء الرحلة، وأن مسؤولية أداء الرحلات تقع بشكل مباشر وفقط على مشغل الرحلة.</ArItem>
        <ArItem letter="ب">لن يحاسب الطرف الثاني الطرف الأول عن أي مطالبة يقدمها المشغل ضد الطرف الأول والتي قد تنتج عن أي فعل أو إغفال من قبل الطرف الثاني أو ركابه.</ArItem>
        <ArItem letter="ت">يقر الطرف الثاني بأنه في حالة القوة القاهرة، لا يتحمل الطرف الأول المسؤولية عن تأخير أو إلغاء الرحلة بسبب القوة القاهرة، والتي قد تحدث قبل أو أثناء وقت الرحلة أو المرور.</ArItem>
        <ArItem letter="ث">لا يتحمل الطرف الأول المسؤولية عن أي أضرار ناتجة عن إلغاء الرحلة بسبب عدم كفاية الموافقات أو التصاريح أو أي مشاكل فنية.</ArItem>
        <ArItem letter="ج">يقر الطرف الثاني بأنه إذا تسبب في أي ضرر للطائرة، فسيقيّم الطرف الأول تكلفة الضرر وسيسوي الطرف الثاني جميع تكاليف الضرر وفقًا لتقييم الضرر.</ArItem>
        <ArItem letter="ح">يقر الطرف الثاني بأن الطرف الأول غير مسؤول عن تصرفات الطرف الثاني أو أعضائه أو ممثليه.</ArItem>

        <ArHeading num="9" title="القوانين المطبقة والاختصاص القضائي" />
        <ArItem letter="خ">يقر الطرف الثاني بأن هذا العقد يخضع لقوانين وأنظمة المملكة العربية السعودية.</ArItem>
        <ArItem letter="د">يقر الطرف الثاني بأنه سيتم إلغاء الرحلة تلقائيًا إذا انتهك الممثلون أيًا من لوائح الدولة.</ArItem>
        <ArItem letter="ذ">يعتبر الطرف الأول غير ملزم أو مسؤولًا عن تصرفات ممثلينا.</ArItem>
        <ArItem letter="ر">يقر الطرف الثاني بأن هذا العقد تحكمه قوانين ولوائح المملكة العربية السعودية وقوانين ولوائح الطيران الدولي.</ArItem>
        <ArItem letter="ز">يقر الطرف الثاني بأنه سيتم إلغاء الرحلة تلقائيًا إذا انتهك هو أو ممثلوه أيًا من تلك اللوائح، مثل التدخين أو اصطحاب الحيوانات الأليفة على متن الطائرة دون إذن، ولا يتحمل الطرف الأول مسؤولية تصرفات ممثلينا.</ArItem>
        <ArItem letter="س">يقر الطرف الثاني بأنه في حالة نشوء نزاع أو خلاف فيما يتعلق بتفسير أداء هذا العقد، وحيث لا يمكن حله عن طريق المفاوضات الودية بين الطرفين، يجب حل هذه النزاعات والخلافات بشكل نهائي من خلال التحكيم. يجرى التحكيم من قبل "المركز السعودي للتحكيم التجاري" في جدة، المملكة العربية السعودية، حيث تكون اللغة الرسمية للتحكيم هي اللغة العربية. يتحمل الطرف الخاسر تكلفة التحكيم.</ArItem>

        <ArHeading num="10" title="الشهادة" />
        <Text style={arStyles.p}>
          يشهد الطرف الثاني بموجب هذا العقد أنه قد قرأ الاتفاقية السابقة، وأنه تلقى شرحها بدقة وأن الطرف الثاني يفهم
          تمامًا الشروط والأحكام التي تشكل العقد بأكمله. اتفق الطرفان على هذا العقد على وجه التحديد على أن هذا العقد
          يجب أن يخضع للتعديل كتابةً فقط وحيث يتم الموافقة عليه وتوقيعه من قبل الطرفين.
        </Text>

        <ArHeading num="11" title="نسخ العقد" />
        <Text style={arStyles.p}>أصدر هذا العقد في نسختين أصليتين، بحيث يلتزم كل طرف بها.</Text>

        <View style={arStyles.sigRow} wrap={false}>
          <View style={arStyles.sigCol}>
            <Text style={arStyles.sigHeading}>الطرف الأول</Text>
            <Text style={arStyles.sigName}>{arHonorific(data.signerHonorific)}/ {data.signerName}</Text>
            <Text style={arStyles.sigTitle}>{data.signerTitle}</Text>
            <View style={arStyles.sigLineRow}>
              <View style={arStyles.sigLineLabelGroup}>
                <Text style={arStyles.sigLineLabel}>التاريخ</Text>
                <Text style={arStyles.sigLineLabel}>:</Text>
              </View>
              <Text style={arStyles.sigLineBlank}>___________________</Text>
            </View>
            <View style={arStyles.sigLineRow}>
              <View style={arStyles.sigLineLabelGroup}>
                <Text style={arStyles.sigLineLabel}>التوقيع</Text>
                <Text style={arStyles.sigLineLabel}>:</Text>
              </View>
              <Text style={arStyles.sigLineBlank}>___________________</Text>
            </View>
          </View>
          <View style={arStyles.sigCol}>
            <Text style={arStyles.sigHeading}>الطرف الثاني</Text>
            <Text style={arStyles.sigName}>
              {data.secondPartySignerRole === 'passenger' ? 'الراكب الرئيسي:' : 'ممثل الراكب:'}
            </Text>
            <Text style={arStyles.sigTitle}> </Text>
            <View style={arStyles.sigLineRow}>
              <View style={arStyles.sigLineLabelGroup}>
                <Text style={arStyles.sigLineLabel}>التاريخ</Text>
                <Text style={arStyles.sigLineLabel}>:</Text>
              </View>
              <Text style={arStyles.sigLineBlank}>___________________</Text>
            </View>
            <View style={arStyles.sigLineRow}>
              <View style={arStyles.sigLineLabelGroup}>
                <Text style={arStyles.sigLineLabel}>التوقيع</Text>
                <Text style={arStyles.sigLineLabel}>:</Text>
              </View>
              <Text style={arStyles.sigLineBlank}>___________________</Text>
            </View>
          </View>
        </View>

        <ArPageFooter />
        {/* See the English version's comment above. */}
        <ArPageFooterCover />
        <ArPageNum />
      </Page>
    </Document>
  );
}

export async function generateClientContractPdf(data: ClientContractData, lang: 'en' | 'ar'): Promise<Blob> {
  const Doc = lang === 'ar' ? ClientContractDocumentAR : ClientContractDocumentEN;
  return await pdf(<Doc data={data} />).toBlob();
}
