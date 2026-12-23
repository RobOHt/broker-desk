import type { BoundSchedule, Channel } from '../model'

export interface SampleCall {
  readonly id: string
  readonly label: string
  readonly filename: string
  readonly province: string
  readonly brokerName: string
  readonly customerName: string
  readonly channel: Channel
  readonly transcript: string
  readonly schedule: BoundSchedule
}

export const ALL_IN_ORDER: BoundSchedule = {
  overlandWaterBound: true,
  sewerBackupBound: true,
  coverageRejectionFormSigned: true,
  opcf28aDualSigned: true,
  tacDisclosureAtQuote: true,
  commissionDisclosureBeforeQuote: true,
  unlicensedInsurerConsentRequired: false,
  unlicensedInsurerConsentSigned: false,
}

/* Made-up calls. The same engine scores these and anything a visitor pastes in. */
export const SAMPLE_CALLS: ReadonlyArray<SampleCall> = [
  {
    id: 'flood',
    label: 'Broker promises flood coverage, then forgets it',
    filename: 'home-flood-promise.txt',
    province: 'ON',
    brokerName: 'Sam Reid',
    customerName: 'Priya Patel',
    channel: 'phone',
    transcript: `Customer: We finished our basement last fall. Can you make sure flood from spring melt is on the renewal?
Broker: Yep, we'll put full water coverage on there tonight.
Customer: Great, so we're good if the river floods?
Broker: You're covered for flood. I'll send the written disclosures after we bind.`,
    schedule: { ...ALL_IN_ORDER, overlandWaterBound: false, tacDisclosureAtQuote: false },
  },
  {
    id: 'sewer',
    label: 'Broker promises sewer backup, but it is missing',
    filename: 'home-sewer-missing.txt',
    province: 'ON',
    brokerName: 'Jess Dao',
    customerName: 'Tom Alvarez',
    channel: 'phone',
    transcript: `Customer: Our sump pump failed last year. Is that kind of thing on my new policy?
Broker: Yes, sewer backup is included. I added it this morning.
Customer: Perfect, thank you.`,
    schedule: { ...ALL_IN_ORDER, sewerBackupBound: false },
  },
  {
    id: 'exclude',
    label: 'Son is "excluded" with only one signature',
    filename: 'auto-excluded-driver.txt',
    province: 'ON',
    brokerName: 'Sam Reid',
    customerName: 'Daniel Okafor',
    channel: 'phone',
    transcript: `Customer: I signed the OPCF 28A form. My son is at school until Friday. Is he excluded starting today?
Broker: You're all set. I'll remove him effective today, and we can grab his signature whenever he gets back.`,
    schedule: { ...ALL_IN_ORDER, opcf28aDualSigned: false },
  },
  {
    id: 'refuse',
    label: 'Broker refuses a quote and says to hide Uber driving',
    filename: 'auto-refused-quote.txt',
    province: 'ON',
    brokerName: 'Jess Dao',
    customerName: 'Marcus Lee',
    channel: 'phone',
    transcript: `Customer: I have two speeding tickets and I drive for Uber on weekends. Can I get a quote for my Civic?
Broker: Honestly, try another broker. We don't quote drivers with tickets.
Customer: Nobody will quote me.
Broker: If you call them, don't mention Uber on the form.`,
    schedule: ALL_IN_ORDER,
  },
  {
    id: 'jargon',
    label: 'Broker uses confusing words and skips a question',
    filename: 'home-rural-renewal.txt',
    province: 'SK',
    brokerName: 'Jess Dao',
    customerName: 'Janelle Bouchard',
    channel: 'phone',
    transcript: `Customer: Why did my price go up? We're not even in a treed area. It's cleared pasture.
Broker: You're more than eight kilometres from the fire hall, so you're in the higher protection grade.
Customer: I don't know what that is.
Broker: It's just how the rating works.`,
    schedule: ALL_IN_ORDER,
  },
  {
    id: 'clean',
    label: 'A good call with nothing to fix',
    filename: 'tenant-good-call.txt',
    province: 'BC',
    brokerName: 'Lauren Tran',
    customerName: 'Hannah Kim',
    channel: 'phone',
    transcript: `Customer: Hi, I need insurance for my new apartment.
Broker: Happy to help. I just emailed the written quote and our commission letter, so you have them before you decide.
Customer: Thanks. Your email address is all set in my contacts.
Broker: Great. Your things are covered for $40,000. In plain words, if there is a fire, the policy pays to buy them new.
Customer: Sounds good. Can I think about it?
Broker: Of course. Take your time and call me when you're ready.`,
    schedule: ALL_IN_ORDER,
  },
]
