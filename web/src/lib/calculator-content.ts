/**
 * The words around each calculator: titles, explanations, worked examples, FAQs.
 *
 * Kept as plain data (no React) so the server route, the sitemap and the tests
 * all read the same copy, and so the FAQ structured data is generated from the
 * exact strings that are shown on the page. The formulas below describe what
 * `lib/calc.ts` actually computes — if one changes, change the other.
 */

/** The value reported to analytics as `calculator`. Stable: PostHog history keys on it. */
export type CalculatorTool = "sip" | "fd" | "rd" | "loan" | "goal";

export type CalculatorSlug = "sip" | "fd" | "rd" | "emi" | "goal";

export interface Faq {
  question: string;
  answer: string;
}

export interface WorkedExample {
  /** The inputs, in the units `lib/calc.ts` takes them. */
  inputs: Record<string, number>;
  /** Whole-rupee results the text below quotes; tests recompute them from `calc.ts`. */
  results: Record<string, number>;
  /** The example worked through, one line per step. */
  steps: string[];
}

export interface CalculatorContent {
  slug: CalculatorSlug;
  tool: CalculatorTool;
  /** Short name, for lists and breadcrumbs. */
  name: string;
  /** One line saying what it answers, for the hub list. */
  blurb: string;
  /** The `<title>`, used as-is (absolute). */
  title: string;
  /** The meta description, at most 155 characters. */
  description: string;
  h1: string;
  intro: string;
  /** Formula lines, plain text. */
  formula: string[];
  variables: { term: string; meaning: string }[];
  /** A sentence on what the formula assumes. */
  assumptions: string;
  example: WorkedExample;
  faqs: Faq[];
}

/** Whole rupees with Indian digit grouping: 2323391 -> "₹23,23,391". */
export function inr(value: number): string {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

export const HUB_DESCRIPTION =
  "Free SIP, fixed deposit, recurring deposit, loan EMI and savings goal calculators. Figures update as you type, no sign-up needed.";

export const DISCLAIMER =
  "These are projections, not promises — returns are assumed steady and tax is not deducted. Real markets do neither.";

export const CALCULATORS: CalculatorContent[] = [
  {
    slug: "sip",
    tool: "sip",
    name: "SIP",
    blurb: "What investing the same amount every month could grow into.",
    title: "SIP Calculator — Monthly Investment Returns | PocketFlow",
    description:
      "Free SIP calculator: see what a monthly investment could be worth after a number of years at an assumed return. Works in rupees, no sign-up needed.",
    h1: "SIP Calculator",
    intro:
      "A SIP (systematic investment plan) puts the same amount into an investment every month. Enter the monthly amount, an assumed yearly return and how long you will keep going, and this calculator shows what the pot could be worth at the end and how much of it is growth.",
    formula: [
      "Future value = P × [((1 + i)^n − 1) ÷ i] × (1 + i)",
      "i = annual return ÷ 12 ÷ 100",
      "n = number of months = years × 12",
    ],
    variables: [
      { term: "P", meaning: "the amount you invest every month." },
      { term: "i", meaning: "the assumed return for one month, as a decimal." },
      { term: "n", meaning: "how many monthly instalments you make." },
    ],
    assumptions:
      "Each instalment is assumed to go in at the start of the month and earn that month's growth, with growth compounding monthly at a steady rate. Real funds move up and down, so an actual SIP will not follow a straight line.",
    example: {
      inputs: { monthly: 10000, ratePercent: 12, years: 10 },
      results: { invested: 1200000, value: 2323391, gain: 1123391 },
      steps: [
        `Invest ${inr(10000)} a month for 10 years, so n = 120 instalments and ${inr(1200000)} goes in from your pocket.`,
        "At an assumed 12% a year, i = 12 ÷ 12 ÷ 100 = 0.01.",
        `The formula gives about ${inr(2323391)} at the end of 10 years.`,
        `That is ${inr(1123391)} of growth on top of the ${inr(1200000)} you paid in.`,
      ],
    },
    faqs: [
      {
        question: "How is the SIP maturity amount calculated?",
        answer:
          "Each monthly instalment is compounded at the assumed monthly rate from the month it is paid until the end. The calculator adds up all of those, which is what the formula P × [((1 + i)^n − 1) ÷ i] × (1 + i) does in one step.",
      },
      {
        question: "What return should I enter for a SIP?",
        answer:
          "There is no correct number, because market-linked returns are not fixed. Many people try a few values, such as 8%, 10% and 12%, to see a range rather than relying on one figure. Past returns of a fund do not guarantee what it will do next.",
      },
      {
        question: "Does the calculator include taxes, exit loads or fund charges?",
        answer:
          "No. It shows the gross figure for the rate you enter. Taxes, exit loads and expense ratios would lower what you actually receive, so treat the result as an upper-end estimate.",
      },
      {
        question: "Is a SIP the same as a recurring deposit?",
        answer:
          "No. A recurring deposit pays a fixed interest rate agreed in advance. A SIP invests in market-linked instruments such as mutual funds, so the final value can be higher or lower than any projection. The maths of the two projections is similar, which is why both calculators use the same monthly compounding formula.",
      },
      {
        question: "What happens if I increase the monthly amount or the number of years?",
        answer:
          "Both raise the final value. Growth compounds on earlier growth, so try changing the years and the amount one at a time to compare how each affects the gain.",
      },
    ],
  },
  {
    slug: "fd",
    tool: "fd",
    name: "Fixed deposit",
    blurb: "What a one-off deposit is worth when it matures.",
    title: "FD Calculator — Fixed Deposit Maturity Amount | PocketFlow",
    description:
      "Free FD calculator: find the maturity amount and interest on a fixed deposit for any rate, tenure and compounding (quarterly, monthly, yearly). In rupees.",
    h1: "FD Calculator",
    intro:
      "A fixed deposit (FD) locks a lump sum for a set time at a fixed interest rate. Enter the deposit, the rate, how long it is for and how often interest compounds, and this calculator shows the maturity amount and the interest you would earn.",
    formula: [
      "Maturity amount = P × (1 + r ÷ m)^(m × t)",
      "Simple interest instead: Maturity amount = P × (1 + r × t)",
    ],
    variables: [
      { term: "P", meaning: "the amount you deposit." },
      { term: "r", meaning: "the annual interest rate as a decimal (7% is 0.07)." },
      { term: "m", meaning: "how many times a year interest is added: 4 for quarterly, 12 for monthly, 2 for half-yearly, 1 for yearly." },
      { term: "t", meaning: "the tenure in years." },
    ],
    assumptions:
      "The rate stays the same for the whole tenure and nothing is withdrawn early. Interest is not reduced for tax, and no TDS is deducted here.",
    example: {
      inputs: { principal: 100000, ratePercent: 7, years: 5, perYear: 4 },
      results: { value: 141478, interest: 41478, simpleValue: 135000 },
      steps: [
        `Deposit ${inr(100000)} for 5 years at 7% a year, compounded quarterly, so m = 4 and r = 0.07.`,
        "Each quarter earns 0.07 ÷ 4 = 0.0175, and there are 4 × 5 = 20 quarters.",
        `${inr(100000)} × (1.0175)^20 is about ${inr(141478)} at maturity.`,
        `The interest is about ${inr(41478)}. With simple interest the same deposit would reach ${inr(135000)}.`,
      ],
    },
    faqs: [
      {
        question: "How is FD maturity calculated?",
        answer:
          "Interest is added to the deposit at regular intervals and the next interest is earned on the larger balance. The formula P × (1 + r ÷ m)^(m × t) applies this repeatedly for the whole tenure.",
      },
      {
        question: "Which compounding option should I choose?",
        answer:
          "Check your bank's FD terms, as many Indian banks compound quarterly, which is why that is the default here. More frequent compounding gives slightly more at maturity for the same rate. Choose simple interest if your deposit pays interest out rather than adding it back.",
      },
      {
        question: "Why is my bank's maturity amount slightly different?",
        answer:
          "Banks may count days instead of whole years, round at each step, or use a slightly different compounding rule. TDS and tax also change what you receive. Use this as a close estimate and rely on your bank's certificate for the exact figure.",
      },
      {
        question: "What is the difference between interest earned and the maturity amount?",
        answer:
          "The maturity amount is the total you get back at the end. The interest earned is the maturity amount minus the original deposit.",
      },
      {
        question: "Does the calculator account for early withdrawal or tax?",
        answer:
          "No. It assumes you hold the deposit to the end of the tenure and shows interest before any tax. Early withdrawal usually brings a lower rate or a penalty, which depends on your bank.",
      },
    ],
  },
  {
    slug: "rd",
    tool: "rd",
    name: "Recurring deposit",
    blurb: "What paying a fixed amount in each month returns.",
    title: "RD Calculator — Recurring Deposit Maturity | PocketFlow",
    description:
      "Free RD calculator: see the maturity amount and interest on a recurring deposit from a fixed monthly instalment, rate and tenure in months. In rupees.",
    h1: "RD Calculator",
    intro:
      "A recurring deposit (RD) asks you to pay a fixed amount every month for a set number of months at an agreed interest rate. Enter the monthly instalment, the rate and the tenure, and this calculator shows the maturity amount and the interest.",
    formula: [
      "Maturity amount = P × [((1 + i)^n − 1) ÷ i] × (1 + i)",
      "i = annual rate ÷ 12 ÷ 100",
      "n = number of monthly instalments",
    ],
    variables: [
      { term: "P", meaning: "the instalment you pay every month." },
      { term: "i", meaning: "the monthly interest rate as a decimal." },
      { term: "n", meaning: "the tenure in months." },
    ],
    assumptions:
      "Interest compounds monthly and each instalment is treated as paid at the start of the month. Many banks compound RD interest quarterly, so their maturity figure can differ by a small amount. Tax is not deducted.",
    example: {
      inputs: { monthly: 5000, ratePercent: 7, months: 60 },
      results: { invested: 300000, value: 360053, interest: 60053 },
      steps: [
        `Pay ${inr(5000)} a month for 60 months, so ${inr(300000)} goes in over the tenure.`,
        "At 7% a year, i = 7 ÷ 12 ÷ 100, about 0.005833.",
        `The formula gives a maturity amount of about ${inr(360053)}.`,
        `The interest is about ${inr(60053)}.`,
      ],
    },
    faqs: [
      {
        question: "How is RD maturity calculated?",
        answer:
          "Every monthly instalment earns interest from the month it is paid until maturity, and the interest is added back so it earns interest too. The formula P × [((1 + i)^n − 1) ÷ i] × (1 + i) adds all of those together.",
      },
      {
        question: "What is the difference between an RD and an FD?",
        answer:
          "An FD is one lump sum deposited on day one. An RD is a series of equal monthly deposits, so each instalment earns interest for a different length of time. Choose by whether you have a lump sum now or save from your monthly income.",
      },
      {
        question: "Why does my bank show a different maturity value?",
        answer:
          "Banks commonly compound RD interest every quarter and may count instalments by date. That can make the final figure a little different from this monthly-compounding estimate. Check your bank's RD terms for the exact number.",
      },
      {
        question: "What happens if I miss an instalment?",
        answer:
          "Banks usually charge a small penalty for a late instalment, and the rules vary by bank. This calculator assumes every instalment is paid on time.",
      },
      {
        question: "Is the RD interest taxable?",
        answer:
          "Interest on recurring deposits is generally taxable as income, and banks may deduct TDS above certain limits. This calculator shows interest before tax, so check current rules or ask a tax professional.",
      },
    ],
  },
  {
    slug: "emi",
    // Reported as "loan" since before the pages were split; PostHog history keys on it.
    tool: "loan",
    name: "Loan / EMI",
    blurb: "The monthly payment on a loan, and what it costs in total.",
    title: "EMI Calculator — Loan EMI & Interest | PocketFlow",
    description:
      "Free EMI calculator: work out the monthly EMI, total interest and total repayment on a home, car or personal loan from the amount, rate and tenure.",
    h1: "EMI Calculator",
    intro:
      "An EMI (equated monthly instalment) is the fixed amount you repay each month on a loan. Enter the loan amount, the yearly interest rate and the tenure, and this calculator shows your EMI, the total you will repay and how much of that is interest.",
    formula: [
      "EMI = P × i × (1 + i)^n ÷ [(1 + i)^n − 1]",
      "i = annual interest rate ÷ 12 ÷ 100",
      "n = number of monthly instalments = years × 12",
    ],
    variables: [
      { term: "P", meaning: "the loan amount (the principal you borrow)." },
      { term: "i", meaning: "the monthly interest rate as a decimal." },
      { term: "n", meaning: "the number of monthly instalments." },
    ],
    assumptions:
      "The interest rate stays the same for the whole loan and interest is charged monthly on the balance still owed (a reducing balance). Processing fees, insurance and rate changes on floating-rate loans are not included.",
    example: {
      inputs: { principal: 2500000, ratePercent: 8.5, years: 20 },
      results: { emi: 21696, totalPaid: 5206939, totalInterest: 2706939 },
      steps: [
        `Borrow ${inr(2500000)} at 8.5% a year for 20 years, so n = 240 and i = 8.5 ÷ 12 ÷ 100, about 0.007083.`,
        `The formula gives an EMI of about ${inr(21696)} a month.`,
        `Total repaid over 240 months: about ${inr(5206939)} (worked out from the unrounded EMI).`,
        `Of that, about ${inr(2706939)} is interest on top of the ${inr(2500000)} borrowed (also from the unrounded EMI).`,
      ],
    },
    faqs: [
      {
        question: "How is EMI calculated?",
        answer:
          "EMI = P × i × (1 + i)^n ÷ [(1 + i)^n − 1], where P is the loan amount, i the monthly interest rate and n the number of months. It is the fixed payment that clears the loan, interest included, exactly at the end of the tenure.",
      },
      {
        question: "What happens to my EMI if I choose a longer tenure?",
        answer:
          "The EMI goes down, but you pay interest for more months, so the total interest rises, often by a lot. Try changing the tenure and compare the total repaid.",
      },
      {
        question: "Does the EMI include processing fees or insurance?",
        answer:
          "No. It covers only the principal and interest. Fees, insurance and other charges are separate and depend on the lender.",
      },
      {
        question: "Why does most of my early EMI go towards interest?",
        answer:
          "Interest is charged on the balance still owed, and the balance is largest at the start. So early instalments are mostly interest, and the share going to principal grows over time.",
      },
      {
        question: "Is this accurate for floating-rate loans?",
        answer:
          "It is an estimate. If your lender changes the rate, your EMI or tenure will change too, and this calculator assumes one rate throughout. Use it to compare options, and ask your lender for the exact schedule.",
      },
    ],
  },
  {
    slug: "goal",
    tool: "goal",
    name: "Goal",
    blurb: "What to set aside each month to reach an amount by a date.",
    title: "Goal Calculator — Monthly Savings Needed | PocketFlow",
    description:
      "Free savings goal calculator: find the monthly amount to set aside to reach a target in a number of years at an assumed return. In rupees, no sign-up.",
    h1: "Savings Goal Calculator",
    intro:
      "Start from the amount you want and the date you want it by. Enter the target, an assumed yearly return and the number of years, and this calculator shows how much to put aside every month to get there.",
    formula: [
      "Monthly amount = Target ÷ { [((1 + i)^n − 1) ÷ i] × (1 + i) }",
      "i = annual return ÷ 12 ÷ 100",
      "n = number of months = years × 12",
    ],
    variables: [
      { term: "Target", meaning: "the amount you want to have at the end." },
      { term: "i", meaning: "the assumed return for one month, as a decimal." },
      { term: "n", meaning: "how many monthly deposits you will make." },
    ],
    assumptions:
      "It is the SIP formula turned around: instead of asking what a monthly amount grows into, it asks what monthly amount grows into the target. Deposits are assumed at the start of each month and the return is assumed steady, which real investments are not.",
    example: {
      inputs: { target: 1000000, ratePercent: 12, years: 5 },
      results: { monthly: 12123, totalPaidIn: 727393, growth: 272607 },
      steps: [
        `Target ${inr(1000000)} in 5 years, so n = 60, at an assumed 12% a year, so i = 0.01.`,
        `Dividing the target by the growth factor gives about ${inr(12123)} a month.`,
        `Total paid in over 60 months: about ${inr(727393)} (worked out from the unrounded monthly amount).`,
        `The remaining ${inr(272607)} is expected to come from growth at the assumed rate (also from the unrounded amount).`,
      ],
    },
    faqs: [
      {
        question: "How do I work out how much to save each month for a goal?",
        answer:
          "Divide the target by what a rupee deposited every month would grow into over the period at your assumed return. That is the formula above, and this calculator does the arithmetic as you type.",
      },
      {
        question: "What return should I assume for my goal?",
        answer:
          "The right figure depends on where the money will be held, and no return is guaranteed. A lower assumed return gives a higher monthly amount, and a higher one gives a lower amount, so trying a few values shows the range.",
      },
      {
        question: "What if I set the return to zero?",
        answer:
          "Then there is no growth and the monthly amount is simply the target divided by the number of months.",
      },
      {
        question: "Does the result account for inflation?",
        answer:
          "No. The target is the amount you type, in today's rupees. Inflation would raise the amount you need by the time the goal arrives.",
      },
      {
        question: "Why does a longer time need much less per month?",
        answer:
          "More months means more deposits and more time for growth to build on earlier growth, so each rupee you set aside works harder. This is why starting early lowers the monthly amount so much.",
      },
    ],
  },
];

export const CALCULATOR_SLUGS: CalculatorSlug[] = CALCULATORS.map((c) => c.slug);

export function getCalculator(slug: string): CalculatorContent | undefined {
  return CALCULATORS.find((c) => c.slug === slug);
}

/**
 * The slug for an old `?tool=` value (`loan` was the EMI calculator), or
 * undefined if it is not one of ours.
 */
export function slugForTool(tool: string | null | undefined): CalculatorSlug | undefined {
  return CALCULATORS.find((c) => c.tool === tool)?.slug;
}
