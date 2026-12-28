import { redirect } from "next/navigation";

/**
 * The Dashboard lives at "/" (see app/page.tsx). This route only exists for
 * backwards compatibility with older bookmarks and redirects to the canonical
 * URL so there is a single Dashboard implementation.
 */
export default function DashboardRedirectPage() {
  redirect("/");
}
