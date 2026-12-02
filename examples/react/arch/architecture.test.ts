import { cruise } from "dependency-cruiser";

test("domain does not depend on app; no dependency cycles", async () => {
  const result = await cruise(["src"], {
    validate: true,
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    ruleSet: {
      forbidden: [
        {
          name: "domain-not-to-app",
          severity: "error",
          from: { path: "^src/domain" },
          to: { path: "^src/app" },
        },
        {
          name: "no-circular",
          severity: "error",
          from: {},
          to: { circular: true },
        },
      ],
    },
  });
  if (typeof result.output === "string")
    throw new Error("unexpected string output");
  expect(result.output.summary.violations).toEqual([]);
});
