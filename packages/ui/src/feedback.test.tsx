import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { ActionForm, Feedback } from "./action-form";
import { ToastProvider } from "./overlays";

it("keeps repeated results outside the form and announces failures", async () => {
  let failed = false;
  const { container } = render(
    <ToastProvider>
      <ActionForm
        action={async () =>
          failed
            ? { ok: false, error: { code: "invalid", message: "Try again" } }
            : { ok: true, message: "Category added." }
        }
      >
        <button>Add</button>
      </ActionForm>
    </ToastProvider>,
  );
  const add = screen.getByText("Add");
  for (let i = 0; i < 2; i++) {
    await userEvent.click(add);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Category added.",
    );
    expect(container.querySelector("form [role=status]")).toBeNull();
    await userEvent.click(screen.getByLabelText("Dismiss"));
  }
  failed = true;
  await userEvent.click(add);
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
});
it("preserves inline feedback outside dashboards", () => {
  render(<Feedback>Saved</Feedback>);
  expect(screen.getByText("Saved")).toBeInTheDocument();
});
