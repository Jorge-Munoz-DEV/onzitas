import { describe, expect, it } from "vitest";
import { findCoreImportViolations, findLexicalViolations } from "./verify-architecture.mjs";

describe("architecture verification", () => {
  it("rejects vertical wording outside its vertical folder", () => {
    const word = ["bar", "ber"].join("");
    const source = new URL("../src/", import.meta.url).pathname;
    const allowedPath = `${source}verticals/${word}/copy.ts`;
    const registryPath = `${source}verticals/registry.ts`;
    const violations = findLexicalViolations([
      { path: `${source}app/page.tsx`, content: `const copy = "${word}";` },
      { path: allowedPath, content: `const copy = "${word}";` },
      { path: registryPath, content: `import { vertical } from './${word}';` },
      { path: registryPath, content: `const leaked = "${word}ia";` },
    ]);

    expect(violations).toHaveLength(2);
    expect(violations[0]).toContain("src/app/page.tsx");
    expect(violations[1]).toContain("src/verticals/registry.ts");
  });

  it("rejects framework and adapter imports from core", () => {
    const moduleName = ["rea", "ct"].join("");
    const source = new URL("../src/", import.meta.url).pathname;
    const violations = findCoreImportViolations([
      { path: `${source}core/model.ts`, content: `import type { ReactNode } from "${moduleName}";` },
      { path: `${source}core/allowed.ts`, content: 'import { EntityRef } from "./index";' },
      { path: `${source}app/page.tsx`, content: `import React from "${moduleName}";` },
    ]);

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain(moduleName);
  });
});
