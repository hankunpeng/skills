import { describe, expect, test } from "bun:test";
import { isSafeForRemoteFallback } from "../lib/utils/url";

describe("isSafeForRemoteFallback", () => {
  test("allows standard public HTTP/HTTPS URLs with benign query parameters", () => {
    expect(isSafeForRemoteFallback("https://example.com/posts/hello-world").allowed).toBe(true);
    expect(isSafeForRemoteFallback("https://docs.example.org/guide?page=2&keyboard=us&monkey=1").allowed).toBe(true);
    expect(isSafeForRemoteFallback("http://blog.example.net/article").allowed).toBe(true);
  });

  test("rejects non-HTTP(S) protocols and embedded credentials", () => {
    expect(isSafeForRemoteFallback("file:///etc/passwd").allowed).toBe(false);
    expect(isSafeForRemoteFallback("ftp://example.com/file.txt").allowed).toBe(false);
    expect(isSafeForRemoteFallback("https://user:pass@example.com/private").allowed).toBe(false);
    expect(isSafeForRemoteFallback("https://token@example.com/private").allowed).toBe(false);
  });

  test("rejects localhost, private suffixes, and single-label internal hostnames", () => {
    for (const url of [
      "http://localhost:3000/page",
      "http://app.localhost/page",
      "http://printer.local/status",
      "https://wiki.internal/doc",
      "https://portal.corp/home",
      "https://intranet/dashboard",
    ]) {
      expect(isSafeForRemoteFallback(url).allowed).toBe(false);
    }
  });

  test("rejects private, loopback, link-local, and CGNAT IPv4/IPv6 addresses", () => {
    for (const url of [
      "http://127.0.0.1:8080/api",
      "http://10.0.0.5/doc",
      "http://172.16.0.1/doc",
      "http://172.31.255.254/doc",
      "http://192.168.1.10/doc",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/doc",
      "http://0.0.0.0/doc",
      "http://[::1]:3000/doc",
      "http://[fd12:3456:789a::1]/doc",
      "http://[fe80::1]/doc",
    ]) {
      expect(isSafeForRemoteFallback(url).allowed).toBe(false);
    }

    // Public IPv4 outside private ranges should be allowed
    expect(isSafeForRemoteFallback("https://172.32.0.1/article").allowed).toBe(true);
    expect(isSafeForRemoteFallback("https://8.8.8.8/article").allowed).toBe(true);
  });

  test("rejects URLs with sensitive query parameters", () => {
    for (const url of [
      "https://example.com/doc?token=abc123",
      "https://example.com/doc?access_token=xyz",
      "https://example.com/doc?api_key=secret",
      "https://example.com/doc?X-Amz-Signature=deadbeef",
      "https://example.com/doc?sig=12345",
      "https://example.com/doc?auth=bearer",
      "https://example.com/doc?session=abc",
    ]) {
      expect(isSafeForRemoteFallback(url).allowed).toBe(false);
    }
  });
});
