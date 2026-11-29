// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { RepeatField } from "@/components/repeat-field";

afterEach(cleanup);

describe("RepeatField last date", () => {
  it("shortening the series drops skipped dates that fall after the new last date", () => {
    const onChange = vi.fn();
    render(
      <RepeatField
        startIso="2027-01-02T10:00"
        value={{
          rrule: "FREQ=WEEKLY;BYDAY=SA",
          exdates: ["2027-01-09T18:00:00.000Z", "2027-02-06T18:00:00.000Z"],
        }}
        onChange={onChange}
        inputClass=""
        labelClass=""
      />,
    );
    fireEvent.change(screen.getByLabelText("Last date (optional)"), { target: { value: "2027-01-31" } });
    const next = onChange.mock.calls.at(-1)![0];
    expect(next.rrule).toContain("UNTIL=");
    expect(next.exdates).toEqual(["2027-01-09T18:00:00.000Z"]);
  });
});
