import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { isPrivateAddress } from "../remote-image";

describe("isPrivateAddress", () => {
  it("refuses every IPv4 range a server must not be steered at", () => {
    for (const address of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.255.255.254", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("lets public IPv4 addresses through", () => {
    for (const address of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "100.63.255.255", "11.0.0.1"]) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it("refuses IPv6 loopback, unique-local, link-local and unspecified", () => {
    for (const address of ["::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "febf::1", "ff02::1"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("refuses an IPv4 address written as IPv4-mapped IPv6, in both spellings the URL parser can give", () => {
    // new URL("http://[::ffff:127.0.0.1]/").hostname is "[::ffff:7f00:1]": the hex form, which a dotted-only pattern misses.
    for (const address of ["::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::ffff:169.254.169.254", "::ffff:10.0.0.1", "::ffff:a00:1", "::FFFF:7F00:1", "0:0:0:0:0:ffff:7f00:1"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("refuses IPv4-compatible, NAT64, 6to4, Teredo and documentation addresses (they can embed a private IPv4)", () => {
    for (const address of ["::7f00:1", "::127.0.0.1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2", "2001:db8::1"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });

  it("lets public IPv6 and a mapped PUBLIC IPv4 through", () => {
    for (const address of ["2606:4700:4700::1111", "2a00:1450:4001:81b::200e", "::ffff:8.8.8.8", "::ffff:808:808"]) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it("refuses anything that is not an address at all", () => {
    for (const address of ["", "localhost", "not an ip", "127.0.0.1.evil.com", "1.2.3"]) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
  });
});

describe("fetchRemoteImage with an address in the link", () => {
  it("never connects to a private address written as an IPv6 literal", async () => {
    const { fetchRemoteImage } = await import("../remote-image");
    for (const link of ["http://[::ffff:127.0.0.1]/x.png", "http://[::ffff:7f00:1]:9/x.png", "http://[::1]/x.png", "http://127.0.0.1/x.png", "http://[64:ff9b::7f00:1]/x.png", "http://[2002:7f00:1::]/x.png", "http://0x7f.1/x.png", "http://2130706433/x.png"]) {
      await expect(fetchRemoteImage(link), link).rejects.toThrow(/private address|redirected|download|link/i);
    }
  });
});
