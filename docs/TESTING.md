# Testing & Quality Assurance Documentation

## Automated Test Suite (Vitest + Testing Library)

Run all unit, integration, and E2E domain workflow tests:
```bash
npm run test
```

Run type checking and linting:
```bash
npm run typecheck
npm run lint
```

### Coverage Matrix
- `src/test/domain.test.ts`: Integer paise arithmetic, tax exclusive/inclusive/disabled modes, discount bounds, multilingual EN/TE/HI translation integrity, and PDF-1.4 invoice byte generation with reprint copy markers.
- `src/test/authAndCart.test.tsx`: Staff login form accessibility (`autocomplete`), role-based route protection (confirming kitchen staff cannot access POS/Billing), and session-scoped cart persistence.
- `src/test/e2eWorkflow.test.ts`: Full dine-in lifecycle simulation (QR session -> multi-order placement -> KDS updates -> consolidated bill -> split/partial online + counter payments -> duplicate webhook idempotency -> table session closure -> PDF export).
