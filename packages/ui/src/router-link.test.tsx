import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { LinkContext, RouterLink } from "./router-link";

it("routes pages and query changes but preserves native document actions", () => {
  render(
    <LinkContext.Provider value={(props) => <a {...props} data-routed />}>
      <RouterLink href="/members">Members</RouterLink>
      <RouterLink href="?page=2">Next</RouterLink>
      <RouterLink href="/api/documents/1">Document</RouterLink>
      <RouterLink href="/fitness/members/1/export">Export</RouterLink>
      <RouterLink href="/report" download>
        Download
      </RouterLink>
      <RouterLink href="https://example.org">External</RouterLink>
      <RouterLink href="/print" target="_blank">
        Print
      </RouterLink>
    </LinkContext.Provider>,
  );
  expect(
    screen
      .getAllByRole("link")
      .filter((link) => link.hasAttribute("data-routed"))
      .map((link) => link.textContent),
  ).toEqual(["Members", "Next"]);
});
