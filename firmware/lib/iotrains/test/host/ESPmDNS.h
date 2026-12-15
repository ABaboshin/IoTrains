#pragma once
struct FakeMDNS {
  bool begin(const char *) { return true; }
};
extern FakeMDNS MDNS;
