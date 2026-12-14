import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDocumentRelevance } from './documentValidator.ts';

test('validateDocumentRelevance accepts genuine candidate resumes', () => {
  const resume = `
    Priya Sharma
    priya.sharma@example.com | github.com/priyasharma
    Senior Software Engineer

    Experience
    Backend Engineer, Acme Cloud (2021 - Present)
    - Built distributed Go and TypeScript APIs serving 40k RPS and reduced p99 latency by 38%.
    - Designed PostgreSQL indexing and Redis caching layers.

    Education
    B.Tech in Computer Science, IIT Delhi (2019)

    Skills
    TypeScript, Go, PostgreSQL, Kubernetes, AWS
  `;
  const result = validateDocumentRelevance(resume, 'resume', 'priya_resume.pdf');
  assert.equal(result.valid, true);
});

test('validateDocumentRelevance rejects invoices and receipts uploaded as resumes', () => {
  const invoice = `
    TAX INVOICE #INV-2026-8841
    Bill To: Corner Bakery LLC
    Date: 12/10/2026
    Qty 4 | Espresso Machine Filters | Unit Price $25.00 | Line Total $100.00
    Subtotal: $100.00
    Sales Tax (8%): $8.00
    Grand Total Due: $108.00
    Payment Due within 15 days via Visa **** 4421.
  `;
  const result = validateDocumentRelevance(invoice, 'resume', 'bakery_invoice.pdf');
  assert.equal(result.valid, false);
  assert.match(result.detectedType, /Invoice|Receipt/i);
});

test('validateDocumentRelevance rejects cooking recipes and random notes uploaded as resumes', () => {
  const recipe = `
    Classic Banana Bread
    Prep Time: 15 minutes | Cook Time: 55 minutes | Servings: 8
    Ingredients:
    - 3 ripe bananas, mashed
    - 2 cups of all-purpose flour
    - 1 teaspoon baking soda
    - 1/2 cup melted butter and 3/4 cup sugar
    Directions: Preheat oven to 350 degrees F. Whisk wet ingredients and bake until golden.
  `;
  const result = validateDocumentRelevance(recipe, 'resume', 'banana_bread.txt');
  assert.equal(result.valid, false);
  assert.match(result.detectedType, /Recipe/i);
});

test('validateDocumentRelevance rejects gibberish and unrelated paragraphs', () => {
  const randomNote = `
    Yesterday we walked down to the lake and watched the ducks swim near the wooden dock.
    The weather was sunny and breezy, and we bought two ice cream cones before heading home early.
  `;
  const result = validateDocumentRelevance(randomNote, 'resume', 'diary.txt');
  assert.equal(result.valid, false);

  const lorem = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.';
  const loremRes = validateDocumentRelevance(lorem, 'resume', 'dummy.docx');
  assert.equal(loremRes.valid, false);
});

test('validateDocumentRelevance rejects a Job Description mistakenly dropped into Resumes', () => {
  const jd = `
    Job Description: Senior Product Designer
    About the Role: We are hiring a creative designer to join our team.
    Responsibilities: What you will do day-to-day includes wireframes and design systems.
    Requirements: Must-have Figma proficiency and 5+ years of experience.
    Benefits: Competitive salary range, remote work arrangement. Equal Opportunity Employer. Apply now!
  `;
  const asResume = validateDocumentRelevance(jd, 'resume', 'designer_jd.pdf');
  assert.equal(asResume.valid, false);

  const asJd = validateDocumentRelevance(jd, 'job_description', 'designer_jd.pdf');
  assert.equal(asJd.valid, true);
});

test('validateDocumentRelevance rejects unrelated files uploaded as a Job Description', () => {
  const receipt = `
    SUPERMARKET RECEIPT #4421
    Cashier: Sam | Qty 2 Milk $6.00 | Qty 1 Bread $3.50
    Subtotal: $9.50 | Sales Tax: $0.76 | Total Paid: $10.26 | Change Due: $0.00
  `;
  const result = validateDocumentRelevance(receipt, 'job_description', 'grocery_receipt.jpg');
  assert.equal(result.valid, false);
});
