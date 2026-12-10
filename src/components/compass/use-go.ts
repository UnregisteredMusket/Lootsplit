import { useCallback } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import type { CompassScreen } from "@/lib/quire/compass";
import { appLinkDestination } from "@/lib/quire/feature-navigation";
import { requestSheetSection } from "./sheet-section";

/** Go to an app path without reloading the document (what AppLink does, for code). */
export function useGo() {
  const router = useRouter();
  const href = useRouterState({ select: (state) => state.location.href });
  return useCallback(
    (to: string) => {
      const url = appLinkDestination(to, href);
      void router.navigate({
        to: url.pathname as never,
        search: router.options.parseSearch!(url.search) as never,
        hash: url.hash.slice(1),
      });
    },
    [router, href],
  );
}

/** Open a compass screen: a sheet section opens in place on Home, everything else is a page. */
export function useOpenScreen() {
  const go = useGo();
  return useCallback(
    (screen: CompassScreen) => {
      if (screen.sheet) requestSheetSection(screen.sheet, window.location.pathname !== "/");
      go(screen.href);
    },
    [go],
  );
}

