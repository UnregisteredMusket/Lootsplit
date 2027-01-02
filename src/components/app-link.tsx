import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import type { AnchorHTMLAttributes } from "react";
import { appLinkDestination } from "@/lib/quire/feature-navigation";

/**
 * Route app-owned paths without reloading the document; retain query/hash destinations.
 * `exactCurrent` makes the router mark the link as the current page only on its whole address
 * (path, query and fragment), for a menu that marks its own current row.
 */
export function AppLink({
  href,
  returnLink = false,
  exactCurrent = false,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; returnLink?: boolean; exactCurrent?: boolean }) {
  const router = useRouter();
  const currentHref = useRouterState({ select: (state) => state.location.href });
  const url = appLinkDestination(href, currentHref, !returnLink);
  return (
    <Link
      {...props}
      {...(exactCurrent ? { activeOptions: { exact: true, includeHash: true, includeSearch: true } } : {})}
      to={url.pathname as never}
      search={router.options.parseSearch!(url.search) as never}
      hash={url.hash.slice(1)}
    />
  );
}
