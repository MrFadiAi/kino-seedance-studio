import { describe, expect, it } from "vitest";
import { ROOM_TYPES, buildDraftRooms, guessRoomType } from "@/lib/ingest/rooms";

/**
 * Filename → room-type heuristics (spec §A.1): word-start-anchored keyword
 * matching after camera-noise stripping; compounds match, lookalikes don't.
 */
describe("guessRoomType", () => {
  it("maps every chip-selector type from plain filenames", () => {
    expect(guessRoomType("living-room.jpg")).toBe("living");
    expect(guessRoomType("master-bedroom.jpg")).toBe("bedroom");
    expect(guessRoomType("kitchen.jpg")).toBe("kitchen");
    expect(guessRoomType("bathroom.jpg")).toBe("bath");
    expect(guessRoomType("dining-area.jpg")).toBe("dining");
    expect(guessRoomType("hallway.jpg")).toBe("hallway");
    expect(guessRoomType("terrace.jpg")).toBe("exterior");
    expect(guessRoomType("random-shot.jpg")).toBe("other");
  });

  it("matches compound words via word-start anchoring without end boundary", () => {
    expect(guessRoomType("bathroom-sink.png")).toBe("bath");
    expect(guessRoomType("livingroom-wide.jpg")).toBe("living");
    expect(guessRoomType("bedroom-2.jpg")).toBe("bedroom");
    expect(guessRoomType("rooftop-terrace.jpg")).toBe("exterior");
    expect(guessRoomType("front hall.jpg")).toBe("hallway");
  });

  it("does not match lookalike substrings (Marshall ≠ hallway)", () => {
    expect(guessRoomType("marshall-speakers.jpg")).toBe("other");
    expect(guessRoomType("whitehall-building.jpg")).toBe("other");
    // same word-start anchoring: "yard" inside "backyard" is not word-initial
    expect(guessRoomType("backyard.jpg")).toBe("other");
    // …while real hallway/exterior tokens still match
    expect(guessRoomType("corridor-2.jpg")).toBe("hallway");
    expect(guessRoomType("entrance-lobby.jpg")).toBe("hallway");
    expect(guessRoomType("yard.jpg")).toBe("exterior");
  });

  it("uses the most specific token first and matcher order for overlap", () => {
    expect(guessRoomType("bed.jpg")).toBe("bedroom");
    expect(guessRoomType("bedroom-living.jpg")).toBe("bedroom"); // bedroom matcher runs first
    expect(guessRoomType("shower-room.jpg")).toBe("bath");
    expect(guessRoomType("sitting-lounge.jpg")).toBe("living");
  });

  it("strips camera noise, dates and hashes before matching", () => {
    expect(guessRoomType("IMG_4821.jpg")).toBe("other");
    expect(guessRoomType("IMG_4821 kitchen.jpg")).toBe("kitchen");
    expect(guessRoomType("2026-12-23 kitchen.jpg")).toBe("kitchen");
    expect(guessRoomType("PXL_20261223_091544412.jpg")).toBe("other");
    expect(guessRoomType("dsc0231 bedroom final.jpg")).toBe("bedroom");
    expect(guessRoomType("IMG_a3f8c92d1 bathroom.jpg")).toBe("bath");
  });

  it("covers every alias token of the exterior band", () => {
    expect(guessRoomType("garden-view.jpg")).toBe("exterior");
    expect(guessRoomType("balcony.jpg")).toBe("exterior");
    expect(guessRoomType("pool-deck.jpg")).toBe("exterior");
    expect(guessRoomType("facade-front.jpg")).toBe("exterior");
  });

  it("exposes exactly the spec's eight chip types, in listing order", () => {
    expect(ROOM_TYPES).toEqual([
      "living",
      "bedroom",
      "kitchen",
      "bath",
      "dining",
      "hallway",
      "exterior",
      "other",
    ]);
  });
});

describe("buildDraftRooms", () => {
  it("builds one draft room per asset with the filename guess and anchor", () => {
    const rooms = buildDraftRooms([
      { id: "asset-1", name: "living-room.jpg" },
      { id: "asset-2", name: "bathroom.jpg" },
    ]);
    expect(rooms).toHaveLength(2);
    expect(rooms[0]).toMatchObject({
      label: "Living Room",
      type: "living",
      photoAssetIds: ["asset-1"],
      anchorAssetId: "asset-1",
    });
    expect(rooms[1].type).toBe("bath");
    // ids are unique
    expect(rooms[0].id).not.toBe(rooms[1].id);
  });

  it("falls back to Room N labels when the filename carries no words", () => {
    const rooms = buildDraftRooms([
      { id: "a1", name: "IMG_4821.jpg" },
      { id: "a2", name: "IMG_4822.jpg" },
    ]);
    expect(rooms[0].label).toBe("Room 1");
    expect(rooms[1].label).toBe("Room 2");
  });
});
