/** Help desk categories [3.7]. The first group is offered; the rest are older tickets. */
export const CATEGORY_OPTIONS: Array<[string, string]> = [
  ['it', 'IT and equipment'],
  ['hr', 'HR question'],
  ['payroll', 'Pay and payslips'],
  ['leave', 'Leave'],
  ['facilities', 'Office and facilities'],
  ['idea', 'Idea'],
  ['feedback', 'Feedback'],
  ['complaint', 'Complaint'],
  ['other', 'Something else'],
];

export const CATEGORY_LABEL: Record<string, string> = {
  ...Object.fromEntries(CATEGORY_OPTIONS),
  technical: 'IT and equipment',
  displeasure: 'Complaint',
  others: 'Something else',
};
