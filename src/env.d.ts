/// <reference path="../.astro/types.d.ts" />

declare global {
  namespace App {
    interface Locals {
      user: import('./middleware').AuthUser;
    }
  }
}

export {};
