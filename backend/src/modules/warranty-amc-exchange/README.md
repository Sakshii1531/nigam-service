# warranty-amc-exchange

**Exchange trade-in domain is built** (Phase 5): `ExchangeQuestionSet` (admin-editable), `ExchangeCampaign`, `ExchangeRequest`, pure valuation formula in `exchangeValuation.js`. `POST /exchange/valuate` quotes without persisting; `POST /exchange/requests` persists the computed value (never recomputed later); an `ExchangeRequest` can only be applied to one `Order`.

**Physical-inspection gate (Phase 11 security fix)**: `ExchangeRequest.estimatedValue` is entirely self-reported by the customer, so `buy-commerce/order.service.js` will only apply it as a checkout discount once `status === 'Inspection Approved'`. Nothing in this module transitions that status — it's done by a super-admin via `../super-admin/exchangeRequest.routes.js` (`PATCH /super-admin/exchange-requests/:id/status`) after physically receiving/verifying the traded-in device. See `../../../docs/DATA_MODEL.md`'s Phase 11 addendum for the full reasoning, including the open product question about whether approval should stay platform-wide super-admin or move to a brand/warehouse-scoped role.

**Deferred** (deliberately, see `../../../docs/DATA_MODEL.md` Phase 5 addendum): `ExtendedWarrantyOrder`, `AMCPlan`/`AMCSubscription`/`AMCVisit`, `Claim` — the models exist (Phase 1) but have no service/routes layer yet. See BACKEND_CONTEXT.md §3.7, §3.9.

## NCC Shield and AMC activation (client Buy Section brief, Nov 2026)

Payment alone never activates a plan. Every purchase made through the checkout (and the older
direct purchase routes) is saved as `status: 'Pending Activation'` with `activation.required = true`.
`warrantyDetector.service.js` only applies plans whose `status` is `Active`, so a pending purchase
gives no cover.

- **NCC Shield**: after payment the customer uploads the purchase invoice, product photos, the serial /
  IMEI label photo and the serial number (`protectionActivation.routes.js`, mounted at
  `/api/v1/warranty-amc/activation`), then sends it for review.
- **AMC**: a product photo and the serial number must be on the saved appliance before payment; they are
  copied into the purchase at checkout and the purchase goes to review as soon as it is paid. Price is
  per unit and by appliance age (`agePrices`); visits are multiplied by the number of units.
- **Super Admin → Plan Verification** (`super-admin/protectionVerification.*`): approve (starts the full
  term from that day and issues a certificate number), ask for more information, or reject. A rejected
  paid purchase waits for a refund decision: refund through Razorpay, or record why it is not refunded.
- Files are kept privately in the `protectionDocuments` GridFS bucket.
- Purchases sold before this change have no `activation` block and keep working as before.
