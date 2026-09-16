import { NextRequest, NextResponse } from "next/server";

const FRONTEND = process.env.FRONTEND_ORIGIN || "http://localhost:3000";

function cors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", FRONTEND);
  res.headers.set("Access-Control-Allow-Credentials", "true");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return res;
}

export function middleware(req: NextRequest) {
  if (req.method === "OPTIONS") {
    return cors(new NextResponse(null, { status: 204 }));
  }
  return cors(NextResponse.next());
}

export const config = {
  matcher: "/api/:path*",
};
