// Which build of svertik this is (the commit it was built from) and where its source is: set at build time by
// scripts/legal-notices.ts. Without it (a test, another bundler), the repository itself.

declare const __SVERTIK_BUILD__: { version: string; commit: string; dirty: boolean; source: string } | undefined;

export const REPOSITORY = 'https://github.com/scorcoles/svertik';

export const build = typeof __SVERTIK_BUILD__ === 'undefined' ? { version: '', commit: 'unknown', dirty: false, source: REPOSITORY } : __SVERTIK_BUILD__;
