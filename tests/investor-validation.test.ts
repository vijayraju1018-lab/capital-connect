import assert from "node:assert/strict";
import { test } from "node:test";

import { createInvestorSchema } from "../Investor validation";

test("applies profile defaults and trims the full name", () => {
  const result = createInvestorSchema.parse({
    fullName: "  Ava Patel  "
  });

  assert.equal(result.fullName, "Ava Patel");
  assert.equal(result.investorType, "INDIVIDUAL");
  assert.equal(result.country, "India");
  assert.equal(result.riskProfile, "MEDIUM");
  assert.deepEqual(result.preferredIndustries, []);
});

test("accepts valid profile values and an equal investment range", () => {
  const result = createInvestorSchema.safeParse({
    fullName: "Ava Patel",
    investorType: "INSTITUTIONAL",
    riskProfile: "HIGH",
    preferredIndustries: ["Retail"],
    preferredInvestmentRange: {
      min: 1000,
      max: 1000
    }
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.preferredInvestmentRange?.currency, "INR");
  }
});

test("rejects names outside the allowed trimmed length", () => {
  assert.equal(createInvestorSchema.safeParse({ fullName: "Al" }).success, false);
  assert.equal(
    createInvestorSchema.safeParse({ fullName: `A${"b".repeat(100)}` }).success,
    false
  );
  assert.equal(
    createInvestorSchema.safeParse({ fullName: "   " }).success,
    false
  );
});

test("rejects unsupported investor and risk types", () => {
  assert.equal(
    createInvestorSchema.safeParse({
      fullName: "Ava Patel",
      investorType: "OTHER"
    }).success,
    false
  );
  assert.equal(
    createInvestorSchema.safeParse({
      fullName: "Ava Patel",
      riskProfile: "EXTREME"
    }).success,
    false
  );
});

test("rejects invalid investment range bounds", () => {
  const invalidRanges = [
    { min: -1, max: 10 },
    { min: 0, max: 0 },
    { min: 20, max: 10 }
  ];

  for (const preferredInvestmentRange of invalidRanges) {
    assert.equal(
      createInvestorSchema.safeParse({
        fullName: "Ava Patel",
        preferredInvestmentRange
      }).success,
      false
    );
  }
});
