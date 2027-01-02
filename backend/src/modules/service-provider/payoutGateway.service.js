// Thin gateway adapter for partner wallet withdrawals.
//
// Today: `manual` (NCC Finance transfers via Bank/UPI and enters the real UTR).
// Tomorrow: plug RazorpayX Payouts API right into `initiateAutomatedPayout()`
// without touching earnings.service.js, Partner Payouts queue, refunds, or UI.

export async function initiateAutomatedPayout(_payout) {
  return {
    provider: 'manual',
    status: 'Pending',
    reference: null,
  };
}
