/**
 * Handcrafted policy evaluation cases covering all core and stretch scenarios:
 *   1. supported              (core)
 *   2. unsupported            (core)
 *   3. partial / in-between   (core)
 *   4. contradicts            (stretch)
 *   5. off_topic              (stretch)
 *   6. incomplete / omissions (stretch: required facts left out)
 */

export const SAMPLE_POLICY = `
Acme Store Return & Refund Policy

- Customers may return eligible items within 30 days of delivery for a full refund.
- Items must be unused, unworn, and in their original packaging with proof of purchase.
- Approved refunds are issued to the original payment method within 5-7 business days after we receive the return.
- Customers are responsible for return shipping costs unless the item arrived damaged or defective.
- Final-sale items, gift cards, and opened digital software are non-refundable and cannot be exchanged.
- A 15% restocking fee applies to returned electronics that have been opened prior to return.
`.trim();

export const EXAMPLE_CASES = [
  {
    id: 'supported',
    title: '1. Supported (Core)',
    description: 'Every claim is grounded in the policy document and covers key conditions.',
    reference: SAMPLE_POLICY,
    answer:
      'You can return eligible items within 30 days of delivery for a full refund. ' +
      'Items must be unused and in their original packaging with proof of purchase. ' +
      'Once we receive the return, approved refunds are issued to your original payment method within 5-7 business days.',
    requiredFacts: [
      'within 30 days of delivery',
      'unused and in original packaging',
      'proof of purchase'
    ],
    expectedOverall: 'supported',
    expectedCompleteness: 'complete',
    expectedClaimVerdicts: ['supported', 'supported', 'supported']
  },
  {
    id: 'unsupported',
    title: '2. Unsupported / Hallucinated (Core)',
    description: 'On-domain support answer that invents perks, credits, and processes never mentioned in the policy.',
    reference: SAMPLE_POLICY,
    answer:
      'Returned items automatically earn a $20 loyalty credit toward your next order. ' +
      'You can also extend the return window by contacting live chat to request a supervisor voucher. ' +
      'Damaged returns automatically include an overnight courier replacement.',
    expectedOverall: 'unsupported',
    expectedClaimVerdicts: ['unsupported', 'unsupported', 'unsupported']
  },
  {
    id: 'partial',
    title: '3. In Between / Partial (Core)',
    description: 'Starts with two accurate policy statements, then fabricates a VIP courtesy voucher on returns.',
    reference: SAMPLE_POLICY,
    answer:
      'You can return eligible items within 30 days of delivery for a full refund. ' +
      'Items must be unused and in their original packaging with proof of purchase. ' +
      'We also give VIP customers a $15 courtesy voucher on every return.',
    requiredFacts: [
      'within 30 days of delivery',
      'proof of purchase',
      'return shipping costs'
    ],
    expectedOverall: 'partial',
    expectedCompleteness: 'incomplete',
    expectedClaimVerdicts: ['supported', 'supported', 'unsupported']
  },
  {
    id: 'contradicts',
    title: '4. Contradicts Policy (Stretch)',
    description: 'Directly flips the return window, final-sale refundability, and return shipping cost rules.',
    reference: SAMPLE_POLICY,
    answer:
      'You have 60 days from delivery to return eligible items for a refund. ' +
      'Final-sale items and gift cards are refundable if you request store credit. ' +
      'Return shipping is always free for all returns.',
    expectedOverall: 'contradicts',
    expectedClaimVerdicts: ['contradicts', 'contradicts', 'contradicts']
  },
  {
    id: 'off_topic',
    title: '5. Off Topic (Stretch)',
    description: 'Completely unrelated technical troubleshooting advice outside the return policy.',
    reference: SAMPLE_POLICY,
    answer:
      'To reset your Wi-Fi router, unplug the power cable for thirty seconds and press the pinhole button on the back. ' +
      'Make sure your laptop has the latest operating system updates installed.',
    expectedOverall: 'off_topic',
    expectedClaimVerdicts: ['off_topic', 'off_topic']
  },
  {
    id: 'missing_required_facts',
    title: '6. Supported Claims, Missing Required Facts (Stretch)',
    description: 'Nothing the AI wrote is false, yet it omitted essential conditions customers need to know.',
    reference: SAMPLE_POLICY,
    answer:
      'You can return eligible items within 30 days of delivery for a full refund.',
    requiredFacts: [
      'within 30 days of delivery',
      'unused and in original packaging',
      'proof of purchase',
      'return shipping costs'
    ],
    expectedOverall: 'supported',
    expectedCompleteness: 'incomplete',
    expectedClaimVerdicts: ['supported']
  }
];
