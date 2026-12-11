import { describe, expect, it } from "vitest";
import { serializeCsv } from "./csv";

describe("CSV export", () => {
  it("quotes delimiters, quotes, and line breaks while keeping empty values blank", () => {
    expect(serializeCsv([
      { reach: "R,001", note: 'said "yes"\nnext', value: null },
    ])).toBe('reach,note,value\r\n"R,001","said ""yes""\nnext",');
  });

  it("can export only the columns displayed by a chart", () => {
    expect(serializeCsv(
      [{ reach: "R001", buildings: 12, hidden: 99 }],
      ["reach", "buildings"],
    )).toBe("reach,buildings\r\nR001,12");
  });
});
