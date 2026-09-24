import { NextRequest, NextResponse } from "next/server";
import { applyCors } from "@/lib/cors";

export function middleware(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return applyCors(new NextResponse(null, { status: 204 }), origin);
  }
  return applyCors(NextResponse.next(), origin);
}

export const config = {
  matcher: "/api/:path*",
};
