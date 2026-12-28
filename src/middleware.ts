import { NextResponse } from "next/server";

const SESSION_COOKIE = "smartone_session";

/**
 * Protection des espaces authentifiés. La vérification fine du rôle
 * (résident / gardien / syndic / superadmin) est faite côté serveur
 * dans les layouts et routes API (getAuthorizedUser).
 */
export function middleware(request: Request) {
  const url = new URL(request.url);
  const { pathname } = url;
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split("=")[1];

  const protectedPaths = ["/app", "/guard", "/manager", "/superadmin", "/onboarding"];
  const isProtected = protectedPaths.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  if (isProtected && !token) {
    const loginUrl = new URL("/login", url.origin);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*", "/guard/:path*", "/manager/:path*", "/superadmin/:path*", "/onboarding/:path*"],
};
