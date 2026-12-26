import { createFileRoute } from "@tanstack/react-router";
import { publicPageHead } from "@/lib/deployment/public-urls.mjs";
import { CharacterBuilderPage } from "@/components/website/character-builder-page";
// The free character builder (owner, 2026-12-26): a public page, no account or campaign needed.
export const Route = createFileRoute("/character-builder")({
  head: () => publicPageHead("/character-builder"),
  component: CharacterBuilderPage,
});
