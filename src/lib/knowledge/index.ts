// Composes the filmmaker knowledge base injected into the agent system prompt.
import { CAMERA_KNOWLEDGE } from "@/lib/knowledge/camera";
import { DRAMATURGY_KNOWLEDGE } from "@/lib/knowledge/dramaturgy";
import { SEEDANCE_BASICS_KNOWLEDGE } from "@/lib/knowledge/seedance-basics";
import { SEEDANCE_25_KNOWLEDGE } from "@/lib/knowledge/seedance25";
import { PATTERNS_KNOWLEDGE } from "@/lib/knowledge/patterns";

export function knowledgeBase(): string {
  return [
    SEEDANCE_25_KNOWLEDGE,
    SEEDANCE_BASICS_KNOWLEDGE,
    DRAMATURGY_KNOWLEDGE,
    CAMERA_KNOWLEDGE,
    PATTERNS_KNOWLEDGE,
  ].join("\n\n---\n\n");
}
