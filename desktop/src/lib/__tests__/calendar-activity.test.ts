import { describe, expect, it } from "vitest";
import {
  calendarActivityRange,
  notesUpdatedByDay,
  readCalendarAgenda,
} from "../../../../packages/git-client/calendar-activity";
import { extractFrontmatterDue, extractTasks } from "../calendar-utils";

const first = new Date(2026, 10, 30);
const second = new Date(2026, 11, 1);
const files = [
  { filePath: "/vault/folder/Note.md", relativePath: "folder/Note.md", mtimeMs: second.getTime() },
  { filePath: "/vault/Local.md", relativePath: "Local.md", mtimeMs: second.getTime() },
];
const commit = (date: Date, paths: string[]) => ({
  hash: "test", author: "Tester", date: String(date.getTime() / 1000), message: "", paths,
});

describe("calendar activity", () => {
  it("keeps each note once per day and ignores clean checkout timestamps and missing notes", () => {
    const activity = notesUpdatedByDay(files, [
      commit(first, ["folder/Note.md", "Deleted.md"]), commit(first, ["folder\\Note.md"]),
      commit(new Date(2026, 10, 29), ["folder/Note.md"]),
    ], { isRepo: true, changedFiles: ["Local.md"] }, [first, second]);
    expect([...activity]).toEqual([["2026-11-30", [files[0]]], ["2026-12-01", [files[1]]]]);
  });

  it("uses available modification times for a local vault", () => {
    expect(notesUpdatedByDay(files, [], null, [second]).get("2026-12-01")).toHaveLength(2);
  });

  it("includes the last visible date up to the following local midnight", () => {
    expect(calendarActivityRange([first, second])).toEqual({
      fromSeconds: first.getTime() / 1000, untilSeconds: new Date(2026, 11, 2).getTime() / 1000,
    });
  });

  it("keeps an empty daily note and a due note among the explicitly dated notes", async () => {
    const daily = { filePath: "/vault/2026-12-01.md", relativePath: "2026-12-01.md" };
    const result = await readCalendarAgenda([daily, files[0]], async path => path === daily.filePath ? ""
      : "---\ndue: 2026-12-01\n---\n- [ ] Task @due(2026-12-01)", extractTasks, extractFrontmatterDue, true, () => true);
    expect(result.daily.get("2026-12-01")).toBe(daily.filePath);
    expect([...result.notes.get("2026-12-01")!.values()]).toEqual([daily, files[0]]);
    expect(result.dueCounts.get("2026-12-01")).toBe(2);
  });
});
