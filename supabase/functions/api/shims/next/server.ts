export class NextResponse extends Response {
  static json(data: unknown, init?: ResponseInit) {
    const headers = new Headers(init?.headers);
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json; charset=utf-8");
    }
    return new NextResponse(JSON.stringify(data), {
      ...init,
      headers,
    });
  }

  static redirect(url: string | URL, status = 302) {
    return new NextResponse(null, {
      status,
      headers: { location: String(url) },
    });
  }

  static next() {
    return new NextResponse(null, { status: 200 });
  }
}

export class NextRequest extends Request {
  get nextUrl() {
    return new URL(this.url);
  }
}
